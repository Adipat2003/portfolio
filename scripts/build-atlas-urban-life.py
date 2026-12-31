"""Build three low-poly Atlas city-life models with Blender 5.x.

Run with Blender 5.x:
  blender --background --factory-startup --python scripts/build-atlas-urban-life.py

Sources are metres, Z-up, and face +Y. Each model exports a compact OBJ for the
existing family-buffer bake, a rendered PNG, and a diffable SVG silhouette.
"""

import bpy
import json
import math
from mathutils import Vector
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "models" / "atlas-entities"
OUT.mkdir(parents=True, exist_ok=True)

def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for data in datablocks:
            if data.users == 0:
                datablocks.remove(data)

def material(name, color, metallic=0.0):
    value = bpy.data.materials.new(name)
    value.diffuse_color = (*color, 1.0)
    shader = value.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1.0)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = .66
    return value

RED = material("River red enamel", (.62, .11, .075), .05)
GOLD = material("Warm brass trim", (.88, .58, .20), .12)
DARK = material("Graphite hardware", (.075, .12, .15), .34)
BLUE = material("Blue canvas", (.10, .32, .43), .02)
CLOTH = material("Indigo workwear", (.11, .18, .42), .02)
SKIN = material("Warm skin", (.72, .40, .25))
CREAM = material("Canopy canvas", (.92, .77, .50))

def mesh_object(name, vertices, faces, mat):
    mesh = bpy.data.meshes.new(name + " mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj

def box(name, center, size, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    return obj

def sphere(name, center, scale, mat, segments=8, rings=4):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, location=center)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    return obj

def rod(name, first, second, radius, mat, sides=5):
    a, b = Vector(first), Vector(second)
    direction = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=radius, depth=direction.length,
                                        location=(a + b) / 2)
    obj = bpy.context.object
    obj.name = name
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = direction.to_track_quat("Z", "Y")
    obj.data.materials.append(mat)
    return obj

def wheel(name, y, z, radius=.43, tube=.045, mat=None, segments=8, sides=4):
    if mat is None:
        mat = DARK
    verts, faces = [], []
    for i in range(segments):
        angle = math.tau * i / segments
        cy, cz = y + radius * math.cos(angle), z + radius * math.sin(angle)
        for j in range(sides):
            around = math.tau * j / sides
            verts.append((tube * math.cos(around), cy + tube * math.sin(around) * math.cos(angle),
                          cz + tube * math.sin(around) * math.sin(angle)))
    for i in range(segments):
        for j in range(sides):
            a = i * sides + j
            b = i * sides + (j + 1) % sides
            c = ((i + 1) % segments) * sides + (j + 1) % sides
            d = ((i + 1) % segments) * sides + j
            faces.append((a, b, c, d))
    return mesh_object(name, verts, faces, mat)

def join_parts():
    joined = []
    groups = {}
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            groups.setdefault(obj.name.split(".")[0], []).append(obj)
    for name, objects in groups.items():
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        bpy.ops.object.join()
        bpy.context.view_layer.objects.active.name = name
        joined.append(bpy.context.view_layer.objects.active)
    return joined

def build_cyclist():
    # Two rotating torus-like wheels and a compact rider on a triangulated frame.
    wheel("frontWheel", .77, .46, mat=DARK)
    wheel("rearWheel", -.77, .46, mat=DARK)
    for a, b in [((0, -.77, .46), (0, -.12, .48)), ((0, -.12, .48), (0, .45, .48)),
                 ((0, .45, .48), (0, -.77, .46)), ((0, -.12, .48), (0, -.34, .91)),
                 ((0, -.34, .91), (0, .45, .48)), ((0, -.34, .91), (0, -.05, .93))]:
        rod("frame", a, b, .045, GOLD)
    rod("frame", (0, .45, .48), (0, .48, 1.03), .035, DARK)
    rod("frame", (0, .48, 1.03), (0, .08, 1.03), .035, DARK)
    sphere("torso", (0, -.20, 1.30), (.23, .29, .37), CLOTH)
    sphere("head", (0, -.02, 1.76), (.18, .19, .20), SKIN)
    sphere("head", (0, -.02, 1.91), (.19, .20, .065), GOLD)
    rod("armL", (-.18, -.18, 1.50), (-.26, .12, 1.10), .065, CLOTH)
    rod("armL", (-.26, .12, 1.10), (-.27, .44, 1.02), .055, SKIN)
    rod("armR", (.18, -.18, 1.50), (.26, .12, 1.10), .065, CLOTH)
    rod("armR", (.26, .12, 1.10), (.27, .44, 1.02), .055, SKIN)
    rod("legL", (-.12, -.34, 1.01), (-.18, -.08, .64), .075, CLOTH)
    rod("legL", (-.18, -.08, .64), (-.22, .24, .53), .06, DARK)
    rod("legR", (.12, -.34, 1.01), (.18, -.55, .65), .075, CLOTH)
    rod("legR", (.18, -.55, .65), (.22, -.28, .54), .06, DARK)
    return join_parts()

def build_river_taxi():
    stations = [(-3.0, .04), (-2.5, .55), (-1.7, .95), (1.5, .95), (2.5, .58), (3.0, .04)]
    verts, faces, sides = [], [], 8
    for y, width in stations:
        for index in range(sides):
            angle = math.tau * index / sides
            verts.append((width * math.cos(angle), y, .34 + .30 * math.sin(angle)))
    for row in range(len(stations) - 1):
        for side in range(sides):
            a = row * sides + side
            b = row * sides + (side + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.extend([tuple(range(sides - 1, -1, -1)), tuple((len(stations) - 1) * sides + i for i in range(sides))])
    mesh_object("hull", verts, faces, RED)
    box("cabin", (0, .13, .82), (1.12, 1.58, .96), BLUE)
    box("cabin", (0, .13, 1.34), (1.28, 1.72, .14), RED)
    for side in (-1, 1):
        box("trim", (side * .565, .14, .95), (.05, 1.08, .42), CREAM)
        box("trim", (side * .59, -.95, .86), (.04, .17, .26), GOLD)
    box("trim", (0, 2.08, .69), (1.05, .05, .18), GOLD)
    return join_parts()

def build_riverwalk_cart():
    box("cart", (0, -.08, .59), (1.32, 1.25, .78), RED)
    box("trim", (0, -.08, 1.02), (1.42, 1.32, .10), GOLD)
    for x in (-.45, 0, .45):
        box("goods", (x, -.08, 1.15), (.25, .82, .19), CREAM if int((x + .5) * 3) % 2 else BLUE)
    for y in (-.53, .48):
        wheel("wheels", y, .31, .22, .05, DARK, 8, 4)
    rod("frame", (-.58, -.53, .31), (-.58, -.72, .92), .045, DARK)
    rod("frame", (.58, -.53, .31), (.58, -.72, .92), .045, DARK)
    box("canopy", (0, .00, 1.58), (1.62, 1.48, .16), CREAM)
    for x in (-.52, 0, .52):
        box("canopy", (x, 0, 1.67), (.06, 1.50, .06), RED)
    sphere("torso", (0, 1.00, 1.02), (.24, .24, .38), CLOTH)
    sphere("head", (0, 1.02, 1.52), (.18, .18, .19), SKIN)
    box("head", (0, 1.02, 1.70), (.42, .38, .08), GOLD)
    rod("armL", (-.18, .91, 1.24), (-.43, .56, 1.13), .065, CLOTH)
    rod("armL", (-.43, .56, 1.13), (-.28, .29, 1.18), .052, SKIN)
    rod("armR", (.18, .91, 1.24), (.40, .57, 1.13), .065, CLOTH)
    rod("armR", (.40, .57, 1.13), (.28, .29, 1.18), .052, SKIN)
    rod("legL", (-.10, .97, .68), (-.12, 1.02, .08), .075, CLOTH)
    rod("legR", (.10, .97, .68), (.12, 1.02, .08), .075, CLOTH)
    return join_parts()

def configure_review(meshes, filename, scale):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 16
    scene.render.resolution_x = scene.render.resolution_y = 420
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "Medium High Contrast"
    camera_data = bpy.data.cameras.new("Review camera")
    camera = bpy.data.objects.new("Review camera", camera_data)
    bpy.context.collection.objects.link(camera)
    camera.location = (scale, -scale * 1.25, scale * 1.45)
    camera.rotation_euler = (Vector((0, 0, .8)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = scale * 1.95
    scene.camera = camera
    for name, location, power, size in [("Key", (3, -4, 7), 750, 4), ("Fill", (-5, 1, 4), 430, 4)]:
        data = bpy.data.lights.new(name, "AREA")
        data.energy, data.size = power, size
        light = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(light)
        light.location = location
        light.rotation_euler = (Vector((0, 0, .5)) - light.location).to_track_quat("-Z", "Y").to_euler()
    scene.world.color = (.035, .05, .065)
    scene.render.filepath = str(OUT / filename)

def obj_report(path):
    vertices, parts, active = [], [], None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("o "):
            active = {"name": line[2:].strip(), "indices": [], "faces": []}
            parts.append(active)
        elif line.startswith("v "):
            vertices.append(tuple(map(float, line[2:].split()[:3])))
            if active is not None:
                active["indices"].append(len(vertices) - 1)
        elif line.startswith("f ") and active is not None:
            active["faces"].append([int(token.split("/")[0]) - 1 for token in line[2:].split()])
    report = []
    for part in parts:
        points = [vertices[index] for index in part["indices"]]
        edge_use, volume = {}, 0.0
        for face in part["faces"]:
            for index, first in enumerate(face):
                edge = tuple(sorted((first, face[(index + 1) % len(face)])))
                edge_use[edge] = edge_use.get(edge, 0) + 1
            a = vertices[face[0]]
            for index in range(1, len(face) - 1):
                b, c = vertices[face[index]], vertices[face[index + 1]]
                volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2])
                           + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
        bad_edges = sum(count != 2 for count in edge_use.values())
        if bad_edges:
            raise RuntimeError(part["name"] + " has " + str(bad_edges) + " non-manifold edges")
        report.append({"name": part["name"], "vertices": len(part["indices"]), "faces": len(part["faces"]),
                       "watertight": "ok", "nonManifoldEdges": 0, "volume": round(abs(volume), 6),
                       "bounds": {"low": [min(p[i] for p in points) for i in range(3)],
                                  "high": [max(p[i] for p in points) for i in range(3)]}})
    return report

def blueprint(path, title, kind):
    if kind == "bike":
        graphic = '<circle cx="204" cy="176" r="48"/><circle cx="436" cy="176" r="48"/><path d="M204 176l92-78 64 78H204l72-91 64 91m-72-91h72m-72 0l-19-19m-45 10h41m36-44h-36l-10 34m38-14l54-8m-13 22l28-1"/>'
    elif kind == "boat":
        graphic = '<path d="M80 216l32-42h416l32 42-28 37H108z"/><path d="M208 174v-75h208v75m-185-57h66v47h-66zm88 0h70v47h-70zM80 216h480M145 267h390"/>'
    else:
        graphic = '<path d="M130 182h380v98H130zM108 161h424v22H108zM150 149l26-92h288l26 92M220 151l18-70h45v70m36 0 18-70h45v70"/><circle cx="195" cy="293" r="28"/><circle cx="449" cy="293" r="28"/>'
    path.write_text(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" role="img" aria-label="{title} blueprint">
<rect width="640" height="360" rx="20" fill="#edf3f2"/><g fill="none" stroke="#25384a" stroke-width="12" stroke-linejoin="round" stroke-linecap="round">{graphic}</g>
<text x="28" y="337" fill="#25384a" font-family="sans-serif" font-size="17" font-weight="700">{title.upper()} · BLENDER 5.3 · METRE SCALE</text></svg>\n''', encoding="utf-8")

def export_model(model_id, objects, builder):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.wm.obj_export(filepath=str(OUT / f"{model_id}.obj"), export_selected_objects=True,
                          export_materials=False, export_triangulated_mesh=True,
                          export_normals=False, export_uv=False, forward_axis="Y", up_axis="Z")
    return {"model": model_id, "source": "scripts/build-atlas-urban-life.py",
            "obj": f"models/atlas-entities/{model_id}.obj", "preview": f"models/atlas-entities/{model_id}.png",
            "blueprint": f"models/atlas-entities/{model_id}.svg", "parts": obj_report(OUT / f"{model_id}.obj")}

scene = bpy.context.scene
scene.render.image_settings.file_format = "PNG"
report_path = OUT / "export-report.json"
report = json.loads(report_path.read_text(encoding="utf-8"))
new_reports = []

for model_id, build, scale, kind, title in [
    ("cyclist", build_cyclist, 3.5, "bike", "Sidewalk cyclist"),
    ("river-taxi", build_river_taxi, 6.0, "boat", "River shuttle"),
    ("riverwalk-cart", build_riverwalk_cart, 4.0, "cart", "Riverwalk vendor cart"),
]:
    clear_scene()
    # Rebuild the material datablocks after clearing the previous model.
    RED = material("River red enamel", (.62, .11, .075), .05)
    GOLD = material("Warm brass trim", (.88, .58, .20), .12)
    DARK = material("Graphite hardware", (.075, .12, .15), .34)
    BLUE = material("Blue canvas", (.10, .32, .43), .02)
    CLOTH = material("Indigo workwear", (.11, .18, .42), .02)
    SKIN = material("Warm skin", (.72, .40, .25))
    CREAM = material("Canopy canvas", (.92, .77, .50))
    meshes = build()
    configure_review(meshes, f"{model_id}.png", scale)
    bpy.ops.render.render(write_still=True)
    blueprint(OUT / f"{model_id}.svg", title, kind)
    new_reports.append(export_model(model_id, meshes, build))

report["models"] = [item for item in report["models"] if item["model"] not in {entry["model"] for entry in new_reports}]
report["models"].extend(new_reports)
report_path.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
print("Blender urban models exported: " + ", ".join(entry["model"] for entry in new_reports))
