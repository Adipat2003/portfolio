"""Build and export the low-poly Atlas river kayak with Blender.

Run with Blender 5.x:
  blender --background --factory-startup --python scripts/build-atlas-kayak.py

The authored scene is Z-up and the bow points along +Y, matching the other
entity source meshes. The OBJ is the runtime bake input; the SVG is a small
plan-view blueprint and the PNG is a rendered review image.
"""

import bpy
import math
from mathutils import Vector
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "models" / "atlas-entities"
OUT.mkdir(parents=True, exist_ok=True)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)

def material(name, color, metallic=0.0, roughness=0.62):
    value = bpy.data.materials.new(name)
    value.diffuse_color = (*color, 1.0)
    value.use_nodes = True
    shader = value.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1.0)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return value

hull_mat = material("Harbor vermilion composite", (0.72, 0.16, 0.10), 0.08)
trim_mat = material("Warm ivory deck trim", (0.94, 0.72, 0.36), 0.0)
paddle_mat = material("Graphite paddle", (0.09, 0.16, 0.20), 0.24)

def mesh_object(name, vertices, faces, mat):
    mesh = bpy.data.meshes.new(name + " mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj

# A closed faceted hull. Each ring is an eight-sided vertical ellipse whose
# width narrows at the bow and stern, keeping the kayak legible at map scale.
stations = [(-2.48, .05), (-2.12, .38), (-1.48, .72), (-.65, .88),
            (.35, .90), (1.30, .73), (2.05, .42), (2.48, .05)]
vertices = []
ring = 8
for y, width in stations:
    for step in range(ring):
        angle = math.tau * step / ring
        vertices.append((width * math.cos(angle), y, .22 + .20 * math.sin(angle)))
faces = []
for row in range(len(stations) - 1):
    for step in range(ring):
        a = row * ring + step
        b = row * ring + (step + 1) % ring
        faces.append((a, b, b + ring, a + ring))
faces.append(tuple(range(ring - 1, -1, -1)))
last = (len(stations) - 1) * ring
faces.append(tuple(last + step for step in range(ring)))
mesh_object("hull", vertices, faces, hull_mat)

def ellipse_tube(name, center_y, radius_y, radius_x, z, tube, mat, segments=18, sides=5):
    verts, polys = [], []
    for i in range(segments):
        angle = math.tau * i / segments
        cx, cy = radius_x * math.cos(angle), center_y + radius_y * math.sin(angle)
        for j in range(sides):
            around = math.tau * j / sides
            verts.append((cx + tube * math.cos(around) * math.cos(angle),
                          cy + tube * math.cos(around) * math.sin(angle),
                          z + tube * math.sin(around)))
    for i in range(segments):
        for j in range(sides):
            a = i * sides + j
            b = i * sides + (j + 1) % sides
            c = ((i + 1) % segments) * sides + (j + 1) % sides
            d = ((i + 1) % segments) * sides + j
            polys.append((a, b, c, d))
    return mesh_object(name, verts, polys, mat)

# The open cockpit ring and two small grab loops make it read as a kayak rather
# than a generic boat, while staying inside the asset's face cap.
ellipse_tube("trim", .12, .47, .30, .40, .055, trim_mat)
ellipse_tube("trim", -2.05, .12, .09, .34, .035, trim_mat, 8, 4)
ellipse_tube("trim", 2.03, .12, .09, .34, .035, trim_mat, 8, 4)

def blade(name, center, width, length, depth, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=4, location=center)
    obj = bpy.context.object
    obj.name = name
    obj.scale = (width, length, depth)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    return obj

# The paddle rests diagonally across the cockpit. Its blades sit clear of the
# hull and its shaft is a faceted cylinder.
start, end = Vector((-.98, -.10, .57)), Vector((.98, .10, .57))
direction = end - start
mid = (start + end) / 2
bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=.045, depth=direction.length, location=mid)
shaft = bpy.context.object
shaft.name = "paddle shaft"
shaft.rotation_mode = "QUATERNION"
shaft.rotation_quaternion = direction.to_track_quat("Z", "Y")
shaft.data.materials.append(paddle_mat)
blade("paddle blade bow", end + Vector((.04, .10, 0)), .14, .32, .045, paddle_mat)
blade("paddle blade stern", start - Vector((.04, .10, 0)), .14, .32, .045, paddle_mat)

# Collect runtime parts into three named shells for the existing mesh baker.
for obj in list(bpy.context.scene.objects):
    if obj.name.startswith("paddle"):
        obj.name = "paddle" + obj.name.split(".")[-1] if obj.name.rsplit(".", 1)[-1].isdigit() else "paddle"

for logical in ("trim", "paddle"):
    matches = [obj for obj in bpy.context.scene.objects if obj.type == "MESH" and obj.name.startswith(logical)]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in matches:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = matches[0]
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = logical

# Render a compact product-style review image, with the bow toward upper right.
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.eevee.taa_render_samples = 24
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "Medium High Contrast"
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1
scene.render.resolution_x = 512
scene.render.resolution_y = 512
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.film_transparent = True
scene.camera = bpy.data.objects.new("Review camera", bpy.data.cameras.new("Review camera"))
bpy.context.collection.objects.link(scene.camera)
scene.camera.location = (6.2, -7.5, 7.8)
scene.camera.rotation_euler = (Vector((0, 0, .1)) - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
scene.camera.data.type = "ORTHO"
scene.camera.data.ortho_scale = 6.5
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = str(OUT / "kayak.png")

for name, location, power, size in [
    ("Key", (3, -4, 8), 900, 5),
    ("Fill", (-5, 1, 4), 500, 4),
    ("Rim", (2, 6, 5), 700, 3),
]:
    light_data = bpy.data.lights.new(name, "AREA")
    light_data.energy = power
    light_data.shape = "DISK"
    light_data.size = size
    light = bpy.data.objects.new(name, light_data)
    bpy.context.collection.objects.link(light)
    light.location = location
    light.rotation_euler = (Vector((0, 0, .15)) - light.location).to_track_quat("-Z", "Y").to_euler()

scene.world.color = (.025, .04, .06)
bpy.ops.render.render(write_still=True)

# Export source geometry with object names preserved. Blender's forward axis is
# +Y and up is +Z, matching the bake conversion used for the other models.
bpy.ops.object.select_all(action="DESELECT")
for obj in bpy.context.scene.objects:
    obj.select_set(obj.type == "MESH")
bpy.ops.wm.obj_export(filepath=str(OUT / "kayak.obj"), export_selected_objects=True,
                      export_materials=False, export_triangulated_mesh=True,
                      export_normals=False, export_uv=False, forward_axis="Y", up_axis="Z")

# A diffable SVG plan view serves as the simple hand-review blueprint.
(OUT / "kayak.svg").write_text('''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" role="img" aria-label="Low-poly river kayak plan view">
<rect width="640" height="360" rx="20" fill="#edf3f2"/>
<path d="M320 35 C356 78 370 126 370 180 C370 234 356 282 320 325 C284 282 270 234 270 180 C270 126 284 78 320 35Z" fill="#b93b2c" stroke="#28384b" stroke-width="6"/>
<ellipse cx="320" cy="178" rx="32" ry="52" fill="#192633" stroke="#f2c36e" stroke-width="8"/>
<path d="M240 190L400 166" stroke="#273844" stroke-width="8" stroke-linecap="round"/>
<path d="M228 175L252 207M388 150L412 182" stroke="#273844" stroke-width="17" stroke-linecap="round"/>
<text x="32" y="330" fill="#28384b" font-family="sans-serif" font-size="18" font-weight="700">RIVER KAYAK · PLAN VIEW · BOW +Y</text>
</svg>\n''', encoding="utf-8")

# Update the existing provenance report with the Blender-authored source. The
# report data is read back from the OBJ so the bake and review counts agree.
import json
obj_vertices, parts, active = [], [], None
for line in (OUT / "kayak.obj").read_text(encoding="utf-8").splitlines():
    if line.startswith("o "):
        active = {"name": line[2:].strip(), "indices": [], "faces": []}
        parts.append(active)
    elif line.startswith("v "):
        point = tuple(map(float, line[2:].split()[:3]))
        obj_vertices.append(point)
        if active is not None:
            active["indices"].append(len(obj_vertices) - 1)
    elif line.startswith("f ") and active is not None:
        active["faces"].append([int(token.split("/")[0]) - 1 for token in line[2:].split()])

def bounds(indices):
    points = [obj_vertices[index] for index in indices]
    return ([min(point[axis] for point in points) for axis in range(3)],
            [max(point[axis] for point in points) for axis in range(3)])

model_parts = []
for part in parts:
    low, high = bounds(part["indices"])
    edge_use, signed_volume = {}, 0.0
    for face in part["faces"]:
        for i, first in enumerate(face):
            second = face[(i + 1) % len(face)]
            edge = tuple(sorted((first, second)))
            edge_use[edge] = edge_use.get(edge, 0) + 1
        a = obj_vertices[face[0]]
        for index in range(1, len(face) - 1):
            b, c = obj_vertices[face[index]], obj_vertices[face[index + 1]]
            signed_volume += (a[0] * (b[1] * c[2] - b[2] * c[1])
                              + a[1] * (b[2] * c[0] - b[0] * c[2])
                              + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    boundary_edges = sum(count != 2 for count in edge_use.values())
    model_parts.append({"name": part["name"], "vertices": len(part["indices"]), "faces": len(part["faces"]),
                        "watertight": "ok" if boundary_edges == 0 else "open", "nonManifoldEdges": boundary_edges,
                        "volume": round(abs(signed_volume), 6),
                        "bounds": {"low": low, "high": high}})
    if boundary_edges:
        raise RuntimeError(part["name"] + " is not watertight: " + str(boundary_edges) + " boundary edges")
report_path = OUT / "export-report.json"
report = json.loads(report_path.read_text(encoding="utf-8"))
report["models"] = [item for item in report["models"] if item["model"] != "kayak"]
report["models"].append({"model": "kayak", "source": "scripts/build-atlas-kayak.py",
                         "obj": "models/atlas-entities/kayak.obj", "preview": "models/atlas-entities/kayak.png",
                         "blueprint": "models/atlas-entities/kayak.svg", "parts": model_parts})
report_path.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")

print("Blender kayak exported: hull, trim, paddle")
