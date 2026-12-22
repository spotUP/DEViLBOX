"""python3 tools/test_adf_boot_check.py -- savestate CRAM parser used by adf-boot-check --dump."""
import importlib.util, os, struct, tempfile, unittest, zlib

spec = importlib.util.spec_from_file_location("abc", os.path.join(os.path.dirname(__file__), "adf-boot-check.py"))
abc = importlib.util.module_from_spec(spec); spec.loader.exec_module(abc)


def chunk(name, data, comp):
    body = struct.pack(">I", len(data)) + zlib.compress(data) if comp else data
    return name + struct.pack(">II", len(body) + 12, 1 if comp else 0) + body + b"\0" * (4 - (len(body) & 3))  # save_chunk pads to 4


class CramFromState(unittest.TestCase):
    def roundtrip(self, comp):
        chip = bytes(range(256)) * 2048  # 512 KB
        blob = b"ASF \0\0\0\0" + chunk(b"CPU ", b"x" * 12, False) + chunk(b"CRAM", chip, comp) + chunk(b"BRAM", b"y" * 8, False)
        with tempfile.NamedTemporaryFile(delete=False) as f:
            f.write(blob)
        try:
            self.assertEqual(abc.cram_from_state(f.name), chip)
        finally:
            os.remove(f.name)

    def test_compressed(self):
        self.roundtrip(True)

    def test_uncompressed(self):
        self.roundtrip(False)


class ClockedLengths(unittest.TestCase):
    def test_word_moved_between_ticks_passes(self):
        self.assertEqual(abc.clocked_miss([41, 42, 42, 41, 42], [42, 41, 42, 42, 41]), [])

    def test_two_words_or_drift_fails(self):
        self.assertEqual(abc.clocked_miss([41, 41], [43, 41]), [0])
        self.assertEqual(abc.clocked_miss([41] * 6, [42] * 6), [3, 4, 5])


class VolumeWrites(unittest.TestCase):
    """BenDaglish and BenDaglish-SID, 2026-12-22: extra or repeated volume writes that cannot be heard."""

    def bad(self, ref, disk):
        with tempfile.TemporaryDirectory() as d:
            r, k = os.path.join(d, "r"), os.path.join(d, "k")
            with open(r, "w") as f:
                f.writelines("%.5f AUD0VOL %d\n" % w for w in ref)
            with open(k, "w") as f:
                f.writelines("%d AUD0VOL %d\n" % ((9 + t) * 3546895 + n, v) for t, n, v in disk)
            return abc.paula_compare(r, k, 5)["bad"]

    REF = [(0.1, 0), (0.2, 39), (0.3, 0), (0.4, 39), (0.5, 20)]

    def test_clr_read_cycle_passes(self):
        self.assertEqual(self.bad(self.REF, [(0.1, 0, 0), (0.2, 0, 39), (0.3, 0, 0x2348), (0.3, 4, 0), (0.4, 0, 39), (0.5, 0, 20)]), 0)

    def test_repeated_volume_passes(self):
        self.assertEqual(self.bad(self.REF, [(0.1, 0, 0), (0.2, 0, 39), (0.25, 0, 39), (0.3, 0, 0), (0.4, 0, 39), (0.5, 0, 20)]), 0)

    def test_wrong_late_or_missing_volume_fails(self):
        self.assertGreater(self.bad(self.REF, [(0.1, 0, 0), (0.2, 0, 38), (0.3, 0, 0), (0.4, 0, 39), (0.5, 0, 20)]), 0)
        self.assertGreater(self.bad(self.REF, [(0.1, 0, 0), (0.2, 0, 39), (0.33, 0, 0), (0.4, 0, 39), (0.5, 0, 20)]), 0)
        self.assertGreater(self.bad(self.REF, [(0.1, 0, 0), (0.2, 0, 39), (0.5, 0, 20)]), 0)


if __name__ == "__main__":
    unittest.main()
