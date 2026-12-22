"""python3 tools/test_adf_boot_check.py -- savestate CRAM parser used by adf-boot-check --dump."""
import importlib.util, os, struct, tempfile, unittest, zlib
from unittest import mock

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


class SongEnded(unittest.TestCase):
    """TimFollin, 2026-12-23: a song that ends inside the window has its audio DMA off afterwards."""
    def ended(self, writes):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "r"), "w") as f:
                f.writelines("%.5f AUD%dVOL %d\n" % w for w in writes)
            return abc.song_ended(f.name, 12)

    def test_only_a_song_silent_on_all_channels_has_ended(self):
        end = [(10 + c / 10, c, 0) for c in range(4)]
        self.assertTrue(self.ended([(1, c, 40) for c in range(4)] + end))
        self.assertFalse(self.ended(end[:3] + [(10.3, 3, 20)]))
        self.assertFalse(self.ended(end + [(13, 0, 40), (14, 0, 0)]))
        self.assertFalse(self.ended(end[:3]))


class Protracker4(unittest.TestCase):
    """2026-12-23: UADE writes the loop again on every row, libpt4 once; UADE cannot play the disk's own song."""
    def bad(self, disk):
        with tempfile.TemporaryDirectory() as d:
            r, k = os.path.join(d, "r"), os.path.join(d, "k")
            with open(r, "w") as f:
                f.writelines("%.5f AUD0LEN %d\n" % w for w in [(0.1, 0), (0.2, 50), (0.2001, 30), (0.3, 30), (0.4, 30), (0.5, 60)])
            with open(k, "w") as f:
                f.writelines("%d AUD0LEN %d\n" % ((9 + t) * 3546895, v) for t, v in disk)
            return abc.paula_compare(r, k, 5, loop_repeats=True)["bad"]

    def test_repeated_loop_length_passes_and_a_wrong_one_fails(self):
        self.assertEqual(self.bad([(0.2, 50), (0.2001, 30), (0.5, 60)]), 0)
        self.assertGreater(self.bad([(0.2, 50), (0.2001, 31), (0.5, 60)]), 0)
        self.assertGreater(self.bad([(0.2, 50), (0.5, 60)]), 0)

    def test_with_song_replaces_only_the_slot(self):
        t = {"moduleSlot": {"diskOffset": 8, "maxBytes": 4}, "moduleLengthWord": {"diskOffset": 4, "bytes": 4, "endian": "big"}}
        with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as out:
            adf, song = os.path.join(d, "a.adf"), os.path.join(d, "s.mod")
            for path, data in ((adf, b"x" * 16), (song, b"abc")):
                with open(path, "wb") as f:
                    f.write(data)
            with open(abc.with_song(adf, t, song, out), "rb") as f:
                self.assertEqual(f.read(), b"xxxx\0\0\0\3abcxxxxx")


class SoundImages(unittest.TestCase):
    """2026-12-23: UADE misses the interrupt that writes the loop; allowed only when the next note comes before the loop."""
    def bad(self, words, extra=0.12):
        ref = {(0, "PER"): [(0.1, 640)], (0, "PTR"): [(0.1, 1), (0.34, 1)], (0, "LEN"): [(0.1, words), (0.34, words)]}
        disk = {(0, "PER"): [(0.1, 640)], (0, "PTR"): [(0.1, 1), (extra, 2), (0.34, 1)], (0, "LEN"): [(0.1, words), (extra, 16), (0.34, words)]}
        with mock.patch.object(abc, "paula_writes", side_effect=[ref, disk]):
            return abc.paula_compare("r", "d", 1, lost_loops=True)["bad"]

    def test_only_a_loop_that_is_never_reached_passes(self):
        self.assertEqual(self.bad(4171), 0)       # sample lasts 1.5 s, next note after 0.24 s
        self.assertGreater(self.bad(500), 0)      # sample ends after 0.18 s: the loop is heard
        self.assertGreater(self.bad(4171, 0.2), 0)  # not one tick after the start: no loop write


if __name__ == "__main__":
    unittest.main()
