"""Run in Blender 5.3 in background mode. Never save a source scene."""
import bpy
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'glb'
log = []
def emit(path, objects, animation=False):
    path.parent.mkdir(exist_ok=True,parents=True)
    for obj in bpy.context.scene.objects:
        obj.select_set(False)
    for obj in objects:
        obj.hide_viewport=False
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.update()
    kwargs=dict(filepath=str(path),export_format='GLB',use_selection=True,
        export_cameras=True, export_lights=False, export_yup=True,export_extras=True,
        export_apply=True,export_animations=animation,export_image_format='AUTO',
        export_materials='EXPORT',export_texcoords=True,export_normals=True,export_tangents=True)
    if animation:
        kwargs.update(export_animation_mode='SCENE',export_frame_range=True,
            export_frame_step=1,export_force_sampling=True)
    assert 'FINISHED' in bpy.ops.export_scene.gltf(**kwargs)
    log.append(dict(source=src.relative_to(ROOT).as_posix(),file=path.relative_to(DEST).as_posix(),
                    bytes=path.stat().st_size))
    print('WEB_EXPORT',log[-1],flush=True)

def node(name):
    o=bpy.data.objects.new(name,None)
    bpy.context.scene.collection.objects.link(o)
    return o

def meshes(col):
    return [o for o in col.all_objects if o.type in {'MESH','FONT','CURVE'}]

def grouped(col):
    parent=node(col.name)
    items=meshes(col)
    for o in items:
        o.parent=parent
    return [parent]+items

def anchors():
    result=[]
    col=bpy.data.collections['SEAT_INSTANCES_reference_codes']
    # Linked mesh data, one transform and a stable semantic seat code per anchor.
    for o in list(col.objects):
        if not o.instance_collection:continue
        parts=list(o.instance_collection.objects)
        o.instance_type='NONE'
        o.instance_collection=None
        result.append(o)
        for part in parts:
            part_copy=part.copy()
            col.objects.link(part_copy)
            part_copy.parent=o
            result.append(part_copy)
    return result

select=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
for folder in ('seats','fixtures','screens','auditoriums'):
    for src in sorted((ROOT/folder).glob('*.blend')):
        if select and folder not in select and src.stem not in select:continue
        print("WEB_START",src.name,flush=True)
        bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
        scene=bpy.context.scene
        scene.frame_set(1)
        path=DEST/folder/(src.stem+'.glb')
        for im in bpy.data.images:
            if im.source=='FILE' and not im.packed_file:
                f=ROOT/'textures'/Path(im.filepath.replace(chr(92),'/')).name
                if not f.is_file():raise FileNotFoundError(str(f))
                im.filepath=str(f)
        cols=list(bpy.data.collections)
        if folder=='seats':
            col=next(c for c in cols if c.name.startswith('SV_SEAT_'))
            emit(path,meshes(col))
        elif folder=='fixtures':
            all_parts=[]
            for i,c in enumerate(c for c in cols if c.asset_data):
                parts=grouped(c)
                emit(DEST/'fixtures'/('part_'+c.name+'.glb'),parts)
                parts[0].location=((i%4-1.5)*4,(i//4-.5)*4,0)
                all_parts.extend(parts)
            emit(path,all_parts)
        elif src.stem.endswith('_screen_module'):
            col=next(c for c in cols if c.name.startswith('SV_FORMAT_'))
            emit(path,grouped(col))
        else:
            architecture=[o for o in meshes(bpy.data.collections['AUDITORIUM_ARCHITECTURE']) if not o.hide_render]
            if folder=='auditoriums':
                emit(DEST/'architecture'/(src.stem.replace('_reference_auditorium','')+'.glb'),architecture)
            objects=architecture+anchors()+[o for o in scene.objects if o.type=='CAMERA']
            if folder=='screens':
                # glTF has no Blender viewport-visibility curves. Store group transforms;
                # the conversion step adds discrete glTF scale keys without baking seats.
                for c in cols:
                    if not c.name.startswith('SV_FORMAT_'):continue
                    parts=grouped(c)
                    for o in parts:
                        o.animation_data_clear()
                        o.hide_render=False
                        o.hide_viewport=False
                    objects+=parts
            emit(path,objects)
if not select:
    (DEST/'exports.json').write_text(json.dumps(log,indent=2),encoding='utf8')
