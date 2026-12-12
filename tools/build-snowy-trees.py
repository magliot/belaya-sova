"""Bake the nine snowy obstacle trees from the approved 19/20/21 silhouettes.

Run with Python 3 and numpy. --out keeps a preview separate from the Unity models.
World units are metres, Y up. Root footprints and extents match the original prefabs.
"""
import argparse
import math
from pathlib import Path
import struct

import numpy as np


MODELS = Path(__file__).resolve().parents[1] / "unity/OwlSlope/Assets/Resources/Race/Models"
# Measured X and Z limits about the original trunk centre and minimum Y.
ENVELOPE = (
    ((-1.1565, 1.2112, -1.1570, 1.2651, -.09),
     (-1.3692, 1.4428, -1.3793, 1.4979, -.0996),
     (-1.1189, 1.2855, -1.1570, 1.2651, -.09)),
    ((-2.0578, 2.0732, -1.6931, 1.6700, -.09),
     (-2.5633, 2.7572, -2.2041, 2.1654, -.1087),
     (-1.3757, 4.1792, -2.2041, 2.1654, -.1087)),
    ((-.7958, .8299, -.8183, .8246, -.09),
     (-.9528, .9435, -.9423, .9201, -.0964),
     (-.7751, .8728, -.8183, .8246, -.09)),
)
TOP = (3.61, 7.35, 2.36)
ROOT = (.314, .612, .208)


class Tree:
    def __init__(self, family, variant):
        self.family = family
        self.variant = variant
        self.points = []
        self.colors = []
        self.faces = []

    def vertex(self, point, rgb, tone=1):
        self.points.append(point)
        self.colors.append(tuple(max(0, min(255, round(v * tone))) for v in rgb) + (255,))
        return len(self.points) - 1

    def strip(self, top, bottom):
        for j in range(len(top)):
            i = j - 1
            self.faces.extend(((top[i], top[j], bottom[i]), (bottom[i], top[j], bottom[j])))

    def branch(self, path, sides=6):
        """A continuous taper with bark highlights along each ridge."""
        last = None
        for k, (x, y, z, radius) in enumerate(path):
            previous = path[max(0, k - 1)]
            following = path[min(k + 1, len(path) - 1)]
            axis = np.subtract(following[:3], previous[:3])
            axis /= np.linalg.norm(axis)
            right = np.cross(axis, (0, 0, 1) if abs(axis[2]) < .9 else (1, 0, 0))
            right /= np.linalg.norm(right)
            across = np.cross(right, axis)
            if k == 0 and y < 0:
                right, across = np.array([1., 0, 0]), np.array([0., 0, 1])
            ring = []
            for i in range(sides):
                a = math.tau * i / sides
                col = (176, 97, 52) if k else (105, 54, 39)
                tone = 1 + .19 * math.sin(a * 3 + .7) + .12 * math.cos(a)
                point = (x, y, z) + radius * (math.cos(a) * right + math.sin(a) * across)
                ring.append(self.vertex(point, col, tone))
            if last:
                self.strip(ring, last)
            last = ring
        for j in range(2, sides):
            self.faces.append((last[0], last[j], last[j-1]))

    def tier(self, centre, radius, height, lobes, phase, *, pine=False, peak=False):
        """Snow falls over broad branch tips, leaving a short, darker fringe below."""
        cx, y, cz = centre
        samples = lobes * (3 if pine else 5)
        crown = self.vertex((cx, y + height, cz), (232, 244, 255) if peak else (143, 174, 211))
        underside = self.vertex((cx, y + .14 * height, cz), (22, 60, 55))
        snow = [(.43, .93 if pine else .71, (190, 216, 242)),
                (.83, .73 if pine else .54, (219, 236, 250)),
                (.94, .51 if pine else .38, (179, 209, 239)),
                (.88, .43 if pine else .30, (111, 150, 195))]
        foliage = [(.88, .43 if pine else .30, (26, 64, 54)),
                   (1., .30 if pine else .17, (85, 136, 71)),
                   (.85, .17 if pine else .11, (24, 72, 60))]
        for layers in (snow, foliage):
            last = None
            for r, h, color in layers:
                ring = []
                for i in range(samples):
                    a = math.tau * i / samples
                    wave = a * lobes + .45 * math.sin(3 * a + phase)
                    bulge = (.5 + .5 * math.cos(wave))**.75
                    spread = .81 + .19 * bulge + .077 * math.sin(3 * a + phase) + .045 * math.cos(5 * a - phase)
                    angle = a + phase + .034 * math.sin(4 * a + phase)
                    depth = (.18 * bulge + .070 * math.sin(4 * a - phase) + .055 * math.cos(2 * a + phase)) * r**2
                    if layers is foliage and r == 1:
                        depth += .038 * math.sin(2 * wave + .35)
                    reach = radius * r * spread
                    point = (cx + math.cos(angle) * reach,
                             y + (h - depth) * height,
                             cz + math.sin(angle) * reach)
                    tone = .96 + .05 * bulge + .055 * math.sin(3 * a - phase)
                    ring.append(self.vertex(point, color, tone))
                if last:
                    self.strip(last, ring)
                elif layers is snow:
                    for i in range(samples):
                        self.faces.append((crown, ring[i], ring[i-1]))
                last = ring
            if layers is foliage:
                for i in range(samples):
                    self.faces.append((underside, last[i-1], last[i]))

    def spruce(self):
        height = TOP[self.family]
        root = ROOT[self.family]
        small = self.family == 2
        self.branch([(0, -.09, 0, root), (0, .25, 0, root * .57),
                     (0, height * .64, 0, root * .28), (0, height * .92, 0, .026)], 8)
        levels = (4, 3, 4) if small else (6, 4, 5)
        count = levels[self.variant]
        for j in range(count):
            t = j / (count - 1)
            y = height * (.105 + (.57 if count == 3 else .655) * t)
            h = height * ((.325 if count == 3 else .24) + (.66 / count - .04) * (1 - t))
            radius = (1 if small else 1.34) * (1 - (.62 if count == 3 else .72) * t**1.55)
            phase = j * 2.4 + self.variant * 1.1 + .5
            self.tier((0, y, 0), radius, h, round(10 - 5 * t), phase, peak=j == count-1)

    def pine(self):
        v = self.variant
        # The three Scots pines have distinct branch orders and forks.
        self.branch([(0, -.09, 0, ROOT[self.family]), (0, .47, 0, .35), (-.055, 2.25, 0, .286),
                     (.03, 3.46, 0, .216), (-.12, 4.64, .02, .167), (.05, 5.84, 0, .121),
                     (0, 6.84, .04, .068)], 8)
        branches = [
            [(-1.28, 4.32, .48, .85), (1.30, 4.85, .26, .85), (-.24, 5.49, -1.27, .87),
             (-1.10, 5.89, -.01, .94), (.76, 6.12, .87, .96), (.41, 5.39, 1.17, .72)],
            [(1.74, 3.92, -.2, 1.13), (1.24, 4.52, .78, 1.06), (-1.34, 5.30, .67, 1.07),
             (-.54, 5.70, -1.08, 1.04), (.66, 5.86, -.72, .96), (-.54, 6.08, .73, 1.09)],
            [(-1.89, 3.06, -.22, .89), (-1.44, 4.65, 1.11, .96), (1.09, 4.86, -.91, .78),
             (-.82, 5.61, -.59, 1.06), (.68, 5.95, .82, 1.18), (1.31, 6.12, -.46, .97)],
        ][v]
        for j, (x, y, z, r) in enumerate(branches):
            self.branch([(0, y - 1.08, 0, .165), (.5*x, y - .37, .5*z, .118),
                         (.78*x, y - .26, .78*z, .083), (x, y + .27, z, .055)], 5)
            if j in (0, 1, 3, 5):
                # Small forks carry each spreading canopy out to its underside.
                self.branch([(.50*x, y - .37, .50*z, .079),
                             (.72*x - .25*z, y - .23, .72*z + .25*x, .062),
                             (.91*x - .32*z, y + .24, .91*z + .32*x, .034)], 4)
            self.tier((x, y, z), r, r*.89, 4 if j % 3 != 1 else 5, j * 1.94, pine=True)
        self.tier((0, 6.31, 0), 1.17, 1.04, 5, 1.3, pine=True, peak=True)

    def write(self, folder):
        if self.family == 1:
            self.pine()
        else:
            self.spruce()
        xyz = np.asarray(self.points, dtype=np.float64)
        faces = np.asarray(self.faces, dtype='<i4')
        lo, hi, back, front, bottom = ENVELOPE[self.family][self.variant]
        xyz[xyz[:, 1] < 0, 1] = bottom
        h = TOP[self.family]
        t = np.maximum(0, xyz[:, 1] / h)
        if self.variant == 2:
            xyz[:, 0] += (.26, .24, .25)[self.family] * h * t**1.7
        elif self.variant == 1:
            xyz[:, 0] += .04 * h * t * np.sin(2.4 * t)
        # Fit only the crowns. The base stays centred on the collider.
        for axis, low, high in ((0, lo, hi), (2, back, front)):
            q = xyz[:, axis]
            fitted = np.where(q < 0, low / q.min(), high / q.max())
            q *= 1 + (fitted - 1) * np.minimum(1, t / .012)
        assert np.allclose(xyz.min(axis=0), [lo, bottom, back], atol=.0001)
        assert np.allclose(xyz.max(axis=0), [hi, h, front], atol=.0001)
        assert len(faces) < (6790, 1540, 4550)[self.family]
        a, b, c = xyz[faces].transpose(1, 0, 2)
        normals = np.zeros_like(xyz)
        cross = np.cross(b - a, c - a)
        for corner in faces.T:
            np.add.at(normals, corner, cross)
        normals /= np.linalg.norm(normals, axis=1, keepdims=True)
        assert np.isfinite(normals).all()
        folder.mkdir(parents=True, exist_ok=True)
        key = f"tree{self.family}{self.variant}"
        with (folder / (key + ".bytes")).open("wb") as stream:
            stream.write(struct.pack("<6i", 1, 0, 0, 1, 0, len(xyz)))
            stream.write(xyz.astype('<f4').tobytes())
            stream.write(np.rint(normals * 127).astype('i1').tobytes())
            stream.write(bytes(8 * len(xyz)))
            stream.write(np.asarray(self.colors, dtype='u1').tobytes())
            stream.write(struct.pack('<i', faces.size))
            stream.write(faces.tobytes())
            stream.write(struct.pack('<i', 0))
        print(key, len(xyz), "vertices", len(faces), "triangles")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=MODELS)
    output = parser.parse_args().out
    for family in range(3):
        for variant in range(3):
            Tree(family, variant).write(output)
