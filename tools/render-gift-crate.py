"""Render the menu crate with Blender in background mode. Requires ffmpeg on PATH."""
import math
from pathlib import Path
import subprocess
import tempfile

import bpy
from mathutils import Vector


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 20
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 152, 120
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Khronos PBR Neutral'
scene.world = bpy.data.worlds.new('Winter daylight')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.68, .81, 1, 1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = .48


def paint(name, rgb, metal=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = .48
    return material


def plank(name, at, size, material):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    obj = bpy.context.object
    obj.name, obj.dimensions = name, size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = obj.modifiers.new('Soft edges', 'BEVEL')
    bevel.width, bevel.segments = .038, 3
    obj.modifiers.new('Flat faces', 'WEIGHTED_NORMAL')
    obj.data.materials.append(material)
    return obj


def oval(name, at, scale, material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, location=at)
    obj = bpy.context.object
    obj.name, obj.scale = name, scale
    obj.data.materials.append(material)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def point(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


bark = paint('End grain', (.24, .08, .025))
board = paint('Honey pine', (.40, .17, .049))
rail = paint('Cut pine', (.70, .36, .12))
iron = paint('Blue rivets', (.09, .20, .24), .55)
leaf = paint('Mandarin leaf', (.06, .31, .045))
orange = [paint('Mandarin '+str(i), rgb) for i, rgb in enumerate([
    (1, .20, .008), (.94, .105, .007), (1, .32, .012)])]
for i in range(4):
    plank('Floorboard', ((i-1.5)*.66, 0, .06), (.63, 1.70, .12), board)
for side in (-1, 1):
    for z, height, material in [(.19, .24, board), (.47, .20, rail)]:
        plank('Long slat', (0, side*.88, z), (2.78, .115, height), material)
        plank('End slat', (side*1.34, 0, z), (.105, 1.69, height), material)
    for end in (-1, 1):
        plank('Corner post', (side*1.24, end*.78, .37), (.17, .16, .72), bark)
        for z in (.19, .46):
            oval('Rivet', (side*1.24, end*.94, z), (.05, .022, .05), iron)

# Fill from the visible floor to a mound just above the rim.
bottom = [(x*.63, y*.54, .43) for x, y in [
    (-.5, 0), (1.5, 1), (-1.5, 1), (.5, -1), (.5, 1), (-1.5, -1),
    (1.5, -1), (-.5, 1), (1.5, 0), (-1.5, 0), (-.5, -1), (.5, 0)]]
middle = [(x*.65, y*.52, .87) for x, y in [(0,.5), (-1,-.5), (1,.5), (1,-.5), (-1,.5), (0,-.5)]]
fruit = []
for i, (x, y, z) in enumerate(bottom + middle + [(-.32, 0, 1.28), (.32, 0, 1.26)]):
    radius = .315 + .009*math.sin(2*i)
    body = oval('Mandarin', (x, y, z), (radius, radius*.96, radius*.86), orange[i%3])
    cap = oval('Calyx', (x, y, z+radius*.84), (.069, .060, .017), leaf)
    parts = [body, cap]
    if i % 3 == 0 or i >= 18:
        angle = i*1.55
        blade = oval('Leaf', (x+.084*math.cos(angle), y+.084*math.sin(angle), z+radius*.87), (.13, .049, .019), leaf)
        blade.rotation_euler.z = angle
        parts.append(blade)
    fruit.append(parts)

bpy.ops.object.camera_add(location=(4, -7.8, 6.2))
camera = bpy.context.object
point(camera, (0, 0, .63))
camera.data.type, camera.data.ortho_scale = 'ORTHO', 3.52
scene.camera = camera
for at, power, size, rgb in [((-3,-4,6), 510, 5, (1,.86,.70)), ((3,2,5), 360, 4, (.74,.87,1))]:
    bpy.ops.object.light_add(type='AREA', location=at)
    lamp = bpy.context.object
    lamp.data.energy, lamp.data.shape, lamp.data.size, lamp.data.color = power, 'DISK', size, rgb
    point(lamp, (0,0,.4))

output = Path(__file__).resolve().parents[1] / 'unity/OwlSlope/Assets/WebGLTemplates/MountainRace/art/gift-crate.webp'
with tempfile.TemporaryDirectory() as temp:
    for frame, count in enumerate([0,1,3,5,7,9,11,13,15,17,20]):
        for index, parts in enumerate(fruit):
            for part in parts:
                part.hide_render = index >= count
        scene.render.filepath = str(Path(temp) / f'{frame:02d}.png')
        bpy.ops.render.render(write_still=True)
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(Path(temp)/'%02d.png'),
                    '-vf','tile=11x1','-frames:v','1','-c:v','libwebp','-quality','90',str(output)], check=True)
