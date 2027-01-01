"""
facing.py on made-up models, no card and no TRELLIS: numpy and PIL only.

    python3 model3d/test_facing.py

A made-up figure is turned to a known direction, a "reference picture" of it is
drawn from three-quarter front, and find_front has to bring its face back to +Z.
"""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import facing  # noqa: E402


def blob(rng, centre, radii, colour, count):
    p = rng.normal(size=(count, 3))
    p = p / np.linalg.norm(p, axis=1, keepdims=True) * np.asarray(radii) + np.asarray(centre)
    return p, np.tile(np.asarray(colour, np.float32), (count, 1))


def figure(rng, rod=False):
    """A person-like shape facing +Z: body, head, two arms, two legs, a face on the front of the head and a pack on the back."""
    parts = [
        blob(rng, (0, 1.0, 0), (0.30, 0.45, 0.18), (0.2, 0.3, 0.8), 9000),      # body
        blob(rng, (0, 1.70, 0), (0.20, 0.22, 0.20), (0.9, 0.7, 0.6), 4000),     # head
        blob(rng, (-0.42, 1.05, 0), (0.08, 0.38, 0.08), (0.2, 0.3, 0.8), 2500),  # arms
        blob(rng, (0.42, 1.05, 0), (0.08, 0.38, 0.08), (0.2, 0.3, 0.8), 2500),
        blob(rng, (-0.14, 0.30, 0), (0.10, 0.32, 0.10), (0.3, 0.2, 0.1), 2500),  # legs
        blob(rng, (0.14, 0.30, 0), (0.10, 0.32, 0.10), (0.3, 0.2, 0.1), 2500),
        blob(rng, (0, 1.70, 0.17), (0.12, 0.10, 0.05), (0.1, 0.1, 0.1), 1500),   # face, on the front
        blob(rng, (0, 1.10, -0.24), (0.22, 0.28, 0.10), (0.6, 0.1, 0.1), 3000),  # pack, on the back
    ]
    if rod:  # something long held out to one side, so left and right are not alike
        parts.append(blob(rng, (0.75, 1.3, 0.25), (0.03, 0.9, 0.03), (0.5, 0.35, 0.2), 3000))
    return np.concatenate([p for p, _ in parts]), np.concatenate([c for _, c in parts])


def reference_of(points, colours, yaw):
    """A picture of the model from a camera turned by yaw, as RGBA with the background cut away."""
    mask, picture = facing.small_view(points, colours, yaw)
    big = np.kron(np.dstack([picture, mask.astype(np.float32)]), np.ones((4, 4, 1), np.float32))
    return big


def off_by(a, b):
    return abs((a - b + 180) % 360 - 180)


class Facing(unittest.TestCase):
    def check(self, rod, made_yaw, camera_offset, tolerance, method):
        rng = np.random.default_rng(1)
        points, colours = figure(rng, rod)
        made = facing.turn(points, made_yaw)  # the model as TRELLIS might leave it
        # The picture's camera stands three-quarter front: offset from where the face points.
        face = facing.turn(np.array([[0.0, 0.0, 1.0]]), made_yaw)[0]
        face_yaw = np.degrees(np.arctan2(-face[0], face[2]))
        found = facing.find_front(made, colours, reference_of(made, colours, face_yaw + camera_offset))
        if method:
            self.assertEqual(found["method"], method)
        fixed = facing.turn(made, found["yawDeg"])
        # After the turn the face patch (the dark points) must sit on the +Z side, near the middle.
        dark = fixed[(colours < 0.15).all(axis=1)].mean(axis=0)
        heading = np.degrees(np.arctan2(dark[0], dark[2]))
        self.assertLess(off_by(heading, 0), tolerance, f"made {made_yaw}, camera {camera_offset}: face at {heading:.0f} degrees")

    def test_a_figure_that_is_the_same_left_and_right_is_turned_square_on(self):
        for made_yaw in (0, 90, 180, 250, 37):
            for camera_offset in (35, -35):
                self.check(False, made_yaw, camera_offset, 12, "mirror")

    def test_a_figure_holding_a_rod_still_ends_up_facing_forward(self):
        for made_yaw in (0, 100, 180, 290):
            self.check(True, made_yaw, 30, 50, None)

    def test_a_lopsided_thing_faces_the_way_its_picture_did(self):
        rng = np.random.default_rng(4)
        parts = [blob(rng, (0, 0.5, 0), (0.5, 0.5, 0.2), (0.2, 0.6, 0.3), 8000), blob(rng, (0.6, 1.1, 0.3), (0.15, 0.6, 0.1), (0.8, 0.2, 0.2), 5000),
                 blob(rng, (-0.3, 0.3, -0.5), (0.3, 0.2, 0.4), (0.9, 0.8, 0.1), 5000)]
        points, colours = np.concatenate([p for p, _ in parts]), np.concatenate([c for _, c in parts])
        for camera in (40, 200, 310):
            found = facing.find_front(points, colours, reference_of(points, colours, camera))
            self.assertEqual(found["method"], "picture")
            # Turned so that the picture's camera side is now the +Z side.
            self.assertLess(off_by(found["yawDeg"], camera), 16)

    def test_no_picture_and_no_mirror_plane_leaves_it_as_made(self):
        rng = np.random.default_rng(2)
        points, colours = blob(rng, (0, 0.5, 0), (0.5, 0.5, 0.2), (0.2, 0.6, 0.3), 8000)
        extra, more = blob(rng, (0.6, 1.1, 0.3), (0.15, 0.6, 0.1), (0.8, 0.2, 0.2), 5000)
        third, tint = blob(rng, (-0.3, 0.3, -0.5), (0.3, 0.2, 0.4), (0.9, 0.8, 0.1), 5000)
        points, colours = np.concatenate([points, extra, third]), np.concatenate([colours, more, tint])
        self.assertEqual(facing.find_front(points, colours, None)["method"], "left as made")

    def test_an_empty_picture_is_no_picture(self):
        rng = np.random.default_rng(3)
        points, colours = figure(rng, False)
        self.assertEqual(facing.find_front(points, colours, np.zeros((64, 64, 4), np.float32))["method"], "mirror, no picture")


if __name__ == "__main__":
    unittest.main()
