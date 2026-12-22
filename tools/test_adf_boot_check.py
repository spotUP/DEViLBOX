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

    def bad(self, ref, disk, reg="VOL"):
        with tempfile.TemporaryDirectory() as d:
            r, k = os.path.join(d, "r"), os.path.join(d, "k")
            with open(r, "w") as f:
                f.writelines("%.5f AUD0%s %d\n" % (w[0], reg, w[1]) for w in ref)
            with open(k, "w") as f:
                f.writelines("%d AUD0%s %d\n" % ((9 + t) * 3546895 + n, reg, v) for t, n, v in disk)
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


class PeriodWrites(unittest.TestCase):
    """KrisHatlelid, 2026-12-22: the note-off pair comes once or twice, depending on which interrupt is first."""
    bad = VolumeWrites.bad

    def test_repeats_pass_and_wrong_period_fails(self):
        ref = [(0.1, 427), (0.2, 124), (0.3, 427), (0.4, 124), (0.4001, 124)]
        ok = [(0.1, 0, 427), (0.2, 0, 124), (0.2001, 0, 124), (0.3, 0, 427), (0.4, 0, 124)]
        self.assertEqual(self.bad(ref, ok, "PER"), 0)
        self.assertGreater(self.bad(ref, ok[:3] + [(0.3, 0, 428)] + ok[4:], "PER"), 0)
        self.assertGreater(self.bad(ref, ok[:1] + ok[3:], "PER"), 0)


class FrameLength(unittest.TestCase):
    """PreTracker, 2026-12-22: 313 lines per frame on the Amiga, 312 in UADE, 31 ms apart after 10 s."""

    def compare(self, stretch, late=0.0):
        with tempfile.TemporaryDirectory() as d:
            r, k = os.path.join(d, "ref"), os.path.join(d, "disk")
            with open(r, "w") as f:
                f.writelines("%.6f AUD0PER %d\n" % (0.1 + i * 0.019968, 200 + i % 7) for i in range(500))
            with open(k, "w") as f:
                f.writelines("%d AUD0PER %d\n" % (round((0.1 + i * 0.019968 * 313 / 312 + (late if i > 250 else 0)) * 3546895), 200 + i % 7)
                             for i in range(500))
            return abc.paula_compare(r, k, 9, False, stretch)["bad"]

    def test_only_the_stretched_reference_matches_and_a_late_frame_still_fails(self):
        self.assertGreater(self.compare(1.0), 0)
        self.assertEqual(self.compare(abc.UADE_FRAME), 0)
        self.assertGreater(self.compare(abc.UADE_FRAME, 0.02), 0)


if __name__ == "__main__":
    unittest.main()
