// Blender cannot be clicked by name: it draws its own interface and publishes
// nothing to Windows accessibility, so aiming at it is guessing at a picture.
// Its Python console is the one part that can be driven exactly. The model
// never writes Python. It chooses one of these operations, this file turns it
// into a fixed snippet, and the snippet writes its answer as JSON so the result
// is read from bpy instead of from the screen.
const { randomBytes } = require("node:crypto");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const resultName = "shayef-blender.json";
const resultFile = () => join(tmpdir(), resultName);
const limit = 2000;
const kinds = [
  "cube",
  "circle",
  "cylinder",
  "sphere",
  "cone",
  "plane",
  "torus",
];
const ops = [
  "add_primitive",
  "transform",
  "rename",
  "material_color",
  "list_scene",
  "save_copy",
];
// Anything that could cost him work is refused here, before a key is pressed.
const refused =
  /^(?:render|delete|remove|quit|save_over|overwrite|run|exec|import|open_file|network|fetch|install|addon)/i;

const finite = (value) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  Math.abs(value) <= limit;
const positive = (value) => finite(value) && value > 0 && value <= limit;
const triple = (value) =>
  Array.isArray(value) && value.length === 3 && value.every(finite);
const text = (value, max = 64) =>
  typeof value === "string" &&
  value.trim() === value &&
  value.length > 0 &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);

// Every parameter is checked here. Nothing the model sends reaches Python as
// code: it reaches it as JSON, and the snippet reads the fields it expects.
function clean(args) {
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw Error("Unsupported Blender action");
  const { op } = args;
  if (typeof op !== "string" || !ops.includes(op) || refused.test(op))
    throw Error("Unsupported Blender action");
  const out = { op };
  if (op === "add_primitive") {
    if (!kinds.includes(args.kind)) throw Error("Unsupported Blender shape");
    out.kind = args.kind;
    if (args.radius != null) {
      if (!positive(args.radius)) throw Error("Invalid Blender size");
      out.radius = args.radius;
    }
    if (args.size != null) {
      if (!positive(args.size)) throw Error("Invalid Blender size");
      out.size = args.size;
    }
    if (args.depth != null) {
      if (!positive(args.depth)) throw Error("Invalid Blender size");
      out.depth = args.depth;
    }
    if (args.location != null) {
      if (!triple(args.location)) throw Error("Invalid Blender position");
      out.location = args.location;
    }
    if (args.name != null) {
      if (!text(args.name)) throw Error("Invalid Blender name");
      out.name = args.name;
    }
    return out;
  }
  if (op === "transform") {
    if (args.name != null) {
      if (!text(args.name)) throw Error("Invalid Blender name");
      out.name = args.name;
    }
    for (const key of ["move", "rotate", "scale"]) {
      if (args[key] == null) continue;
      if (!triple(args[key])) throw Error("Invalid Blender transform");
      if (key === "scale" && args[key].some((n) => n <= 0))
        throw Error("Invalid Blender scale");
      out[key] = args[key];
    }
    if (!out.move && !out.rotate && !out.scale)
      throw Error("Unsupported Blender action");
    return out;
  }
  if (op === "rename") {
    if (!text(args.name) || !text(args.to)) throw Error("Invalid Blender name");
    out.name = args.name;
    out.to = args.to;
    return out;
  }
  if (op === "material_color") {
    if (!text(args.name)) throw Error("Invalid Blender name");
    if (typeof args.color !== "string" || !/^#[0-9a-f]{6}$/i.test(args.color))
      throw Error("Invalid Blender colour");
    out.name = args.name;
    out.color = args.color.toLowerCase();
    return out;
  }
  if (op === "save_copy") {
    if (!text(args.name, 80) || /[\\/:*?"<>|]/.test(args.name))
      throw Error("Invalid Blender file name");
    out.name = args.name;
    return out;
  }
  return out;
}

// One snippet per operation. Each ends by writing the same JSON file, so the
// caller always learns what bpy did, including when it failed.
function body({ op, ...p }) {
  if (op === "add_primitive") {
    const at = p.location ? `, location=${tuple(p.location)}` : "";
    const size = p.size ?? 2;
    const radius = p.radius ?? 1;
    const depth = p.depth ?? 2;
    const call = {
      cube: `bpy.ops.mesh.primitive_cube_add(size=${number(size)}${at})`,
      circle: `bpy.ops.mesh.primitive_circle_add(vertices=64, radius=${number(radius)}, fill_type='NGON'${at})`,
      cylinder: `bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=${number(radius)}, depth=${number(depth)}${at})`,
      sphere: `bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=${number(radius)}${at})`,
      cone: `bpy.ops.mesh.primitive_cone_add(vertices=64, radius1=${number(radius)}, depth=${number(depth)}${at})`,
      plane: `bpy.ops.mesh.primitive_plane_add(size=${number(size)}${at})`,
      torus: `bpy.ops.mesh.primitive_torus_add(major_radius=${number(radius)}, minor_radius=${number(radius / 4)}${at})`,
    }[p.kind];
    return [
      call,
      "_object = bpy.context.active_object",
      "_object is not None or _fail('Blender made nothing')",
      p.name ? `_object.name = ${str(p.name)}` : "",
      "bpy.context.view_layer.update()",
      "_out = {'ok': True, 'object': _object.name, 'type': _object.type, " +
        "'location': _round(_object.location), 'dimensions': _round(_object.dimensions)}",
    ].filter(Boolean);
  }
  if (op === "transform") {
    return [
      `_object = _find(${p.name ? str(p.name) : "None"})`,
      p.move
        ? `_object.location = _plus(_object.location, ${tuple(p.move)})`
        : "",
      p.rotate ? `_object.rotation_euler = _radians(${tuple(p.rotate)})` : "",
      p.scale ? `_object.scale = _times(_object.scale, ${tuple(p.scale)})` : "",
      "bpy.context.view_layer.update()",
      "_out = {'ok': True, 'object': _object.name, 'type': _object.type, " +
        "'location': _round(_object.location), 'rotation': _round(_object.rotation_euler), " +
        "'scale': _round(_object.scale), 'dimensions': _round(_object.dimensions)}",
    ].filter(Boolean);
  }
  if (op === "rename") {
    return [
      `_object = _find(${str(p.name)})`,
      `_object.name = ${str(p.to)}`,
      "_out = {'ok': True, 'object': _object.name, 'was': " +
        `${str(p.name)}, 'type': _object.type}`,
    ];
  }
  if (op === "material_color") {
    const hex = p.color.slice(1);
    const rgb = [0, 2, 4].map(
      (at) =>
        Math.round((parseInt(hex.slice(at, at + 2), 16) / 255) * 1000) / 1000,
    );
    return [
      `_object = _find(${str(p.name)})`,
      `_material = bpy.data.materials.new(name=${str(p.name + " colour")})`,
      "_material.use_nodes = True",
      `_material.diffuse_color = (${rgb.join(", ")}, 1)`,
      "_node = _material.node_tree.nodes.get('Principled BSDF')",
      `_node.inputs['Base Color'].default_value = (${rgb.join(", ")}, 1)`,
      "_object.data.materials.clear()",
      "_object.data.materials.append(_material)",
      "_out = {'ok': True, 'object': _object.name, 'material': _material.name, " +
        `'color': ${str(p.color)}}`,
    ];
  }
  if (op === "save_copy") {
    return [
      "_source = bpy.data.filepath",
      "_source or _fail('Save the Blender file first')",
      "_folder = os.path.dirname(_source)",
      `_target = os.path.join(_folder, ${str(p.name + ".blend")})`,
      "os.path.exists(_target) and _fail('That file already exists')",
      "bpy.ops.wm.save_as_mainfile(filepath=_target, copy=True)",
      "_out = {'ok': True, 'file': _target, 'copied_from': _source}",
    ];
  }
  return [
    "_out = {'ok': True, 'file': bpy.data.filepath, 'count': len(bpy.data.objects), " +
      "'objects': [{'name': _o.name, 'type': _o.type, 'location': _round(_o.location), " +
      "'dimensions': _round(_o.dimensions)} for _o in list(bpy.data.objects)[:50]]}",
  ];
}

const number = (value) => String(Number(value));
const tuple = (values) => "(" + values.map(number).join(", ") + ")";
// JSON string escaping is also valid Python string escaping for these values,
// and every value that reaches it has already been checked as text.
const str = (value) => JSON.stringify(value);

const helpers = [
  "def _fail(_message):",
  "    raise ValueError(_message)",
  "def _find(_name):",
  "    _object = bpy.data.objects.get(_name) if _name else bpy.context.active_object",
  "    _object is not None or _fail('No object called ' + str(_name))",
  "    return _object",
  "def _round(_values):",
  "    return [round(float(_v), 4) for _v in _values]",
  "def _plus(_values, _add):",
  "    return tuple(_a + _b for _a, _b in zip(_values, _add))",
  "def _times(_values, _by):",
  "    return tuple(_a * _b for _a, _b in zip(_values, _by))",
  "def _radians(_degrees):",
  "    return tuple(_d * 3.141592653589793 / 180.0 for _d in _degrees)",
];

// The console takes one line, so the whole snippet travels inside exec().
// It writes the answer to one fixed file, tagged with a token that changes on
// every call, so an old file can never be mistaken for this one's result.
function snippet(args, token = randomBytes(8).toString("hex")) {
  const code = [
    "import bpy, json, os, tempfile",
    ...helpers,
    "_out = {}",
    "try:",
    ...body(args).map((line) => "    " + line),
    "except Exception as _error:",
    "    _out = {'ok': False, 'error': str(_error)[:200]}",
    `_out['token'] = ${str(token)}`,
    `open(os.path.join(tempfile.gettempdir(), ${str(resultName)}), 'w', encoding='utf-8')` +
      ".write(json.dumps(_out))",
  ].join("\n");
  return { token, code, line: "exec(" + JSON.stringify(code) + ")" };
}

// What bpy said, or null while the file still holds another call's answer.
function parse(value, token) {
  if (typeof value !== "string" || !value || value.length > 20000) return null;
  let data;
  try {
    data = JSON.parse(value);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || data.token !== token) return null;
  if (data.ok === false)
    return { ok: false, error: String(data.error || "Blender refused it") };
  const answer = { ok: true };
  if (typeof data.object === "string") answer.object = data.object;
  if (typeof data.type === "string") answer.type = data.type;
  if (typeof data.was === "string") answer.was = data.was;
  if (typeof data.material === "string") answer.material = data.material;
  if (typeof data.color === "string") answer.color = data.color;
  if (typeof data.file === "string") answer.file = data.file;
  if (typeof data.count === "number") answer.count = data.count;
  for (const key of ["location", "dimensions", "rotation", "scale"])
    if (Array.isArray(data[key]) && data[key].length === 3)
      answer[key] = data[key].map((n) => Math.round(Number(n) * 10000) / 10000);
  if (Array.isArray(data.objects))
    answer.objects = data.objects
      .filter((item) => item && typeof item.name === "string")
      .slice(0, 50)
      .map((item) => ({
        name: item.name,
        type: typeof item.type === "string" ? item.type : "",
        ...(Array.isArray(item.dimensions) &&
          item.dimensions.length === 3 && {
            dimensions: item.dimensions.map(
              (n) => Math.round(Number(n) * 10000) / 10000,
            ),
          }),
      }));
  return answer;
}

module.exports = {
  clean,
  snippet,
  parse,
  resultFile,
  resultName,
  kinds,
  ops,
  refused,
};

// What the model is offered. It picks an operation; it never writes Python.
const tool = {
  type: "function",
  name: "blender",
  description:
    "Act in Blender through its Python console. Use it when Blender is the window in front, and never click or aim at Blender's own buttons: it publishes nothing to the system, so a click there is a guess. One operation per call, never two. Do not send Python: choose op and its fields. The answer comes back from Blender itself, so use it as the result and do not repeat the same call. If you do not know an object's name, call list_scene first. Refused outright: rendering, deleting, saving over his file, and anything touching other files or the network.",
  parameters: {
    type: "object",
    required: ["op"],
    properties: {
      op: { type: "string", enum: ops },
      kind: {
        type: "string",
        enum: kinds,
        description: "For add_primitive: the shape to make.",
      },
      name: {
        type: "string",
        description:
          "The object's name for transform, rename and material_color; for save_copy, the file's name without .blend.",
      },
      to: { type: "string", description: "For rename: the new name." },
      color: { type: "string", description: "For material_color: #rrggbb." },
      radius: { type: "number", description: "In Blender units." },
      size: { type: "number", description: "In Blender units." },
      depth: { type: "number", description: "In Blender units." },
      location: {
        type: "array",
        items: { type: "number" },
        minItems: 3,
        maxItems: 3,
        description: "x, y, z in Blender units.",
      },
      move: {
        type: "array",
        items: { type: "number" },
        minItems: 3,
        maxItems: 3,
        description: "How far to move on x, y and z, added to where it is.",
      },
      rotate: {
        type: "array",
        items: { type: "number" },
        minItems: 3,
        maxItems: 3,
        description: "Rotation in degrees on x, y and z.",
      },
      scale: {
        type: "array",
        items: { type: "number" },
        minItems: 3,
        maxItems: 3,
        description: "Multiply the current size by this on x, y and z.",
      },
    },
  },
};

// The console only answers after the frame that follows the key press, and a
// big scene can take a moment. Poll the one file until this call's token shows
// up; anything else in it belongs to an earlier call and is ignored.
async function waitFor(deps, token, tries = 14, gap = 300) {
  for (let i = 0; i < tries; i++) {
    await deps.wait(i ? gap : 120);
    deps.check?.();
    let value = null;
    try {
      value = await deps.read();
    } catch {
      value = null;
    }
    const answer = parse(value, token);
    if (answer) return answer;
  }
  return null;
}

// One operation, start to finish. The console is the area under the pointer,
// so the pointer goes into Blender's window first and Shift+F4 turns that area
// into the console. The token in the answer file is the proof that the line
// reached it: no token, no claim that anything happened.
async function run(args, deps) {
  const request = clean(args);
  const at = await Promise.resolve()
    .then(deps.focused)
    .catch(() => null);
  if (!at || !at.frame)
    throw Error("Click the Blender window first, then ask again.");
  const front = await Promise.resolve()
    .then(deps.frontApp)
    .catch(() => null);
  if (front && !/^blender(?:\.exe)?$/i.test(front))
    throw Error(front + " is in front, not Blender.");
  if (at.field)
    throw Error("A text field has the keyboard. Click in Blender first.");
  const bounds = deps.screen();
  const box = at.frame;
  // A frame is in thousandths of the screen, with w and h for its size.
  const width = box.w ?? box.width;
  const height = box.h ?? box.height;
  const centre = {
    x: Math.round(bounds.x + ((box.x + width / 2) * bounds.width) / 1000),
    y: Math.round(bounds.y + ((box.y + height / 2) * bounds.height) / 1000),
  };
  deps.check?.();
  await deps.pointerTo(centre);
  await deps.wait(120);
  deps.check?.();
  await deps.press("shift+f4");
  await deps.wait(300);
  deps.check?.();
  // Switching the area is not a click. If the window did not have the keyboard,
  // the paste below goes nowhere and the console never answers. One click in
  // the console only places a cursor in an empty line.
  if (deps.click) {
    await deps.click(centre);
    await deps.wait(120);
    deps.check?.();
  }
  const { token, line } = snippet(request);
  await deps.paste(line);
  await deps.wait(250);
  deps.check?.();
  await deps.press("enter");
  const answer = await waitFor(deps, token);
  if (!answer)
    throw Error(
      "Blender's console did not answer, so the line may not have reached it. Nothing else was changed. Look at the scene and ask again.",
    );
  if (answer.ok === false) throw Error("Blender refused it: " + answer.error);
  return answer;
}

module.exports = {
  clean,
  snippet,
  parse,
  run,
  tool,
  resultFile,
  resultName,
  kinds,
  ops,
  refused,
};
