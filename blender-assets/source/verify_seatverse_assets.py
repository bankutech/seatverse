import bpy,pathlib,json,math,hashlib
R=pathlib.Path(__file__).resolve().parent.parent
rooms=json.loads((R/'source/reference_layouts.json').read_text(encoding='utf-8-sig'))
errors=[];checks=[]
def images_ok():
    missing=[]
    for im in bpy.data.images:
        if im.source=='FILE' and not im.packed_file:
            f=pathlib.Path(bpy.path.abspath(im.filepath))
            if not f.is_file():missing.append(im.filepath)
    return missing
for r in rooms:
    p=R/'auditoriums'/f"{r['key']}_reference_auditorium.blend"
    if not p.exists():errors.append([r['key'],'missing file']);continue
    bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False)
    c=bpy.data.collections.get('SEAT_INSTANCES_reference_codes')
    if not c:errors.append([r['key'],'missing seat collection']);continue
    found={o['seat_code']:o for o in c.objects if 'seat_code' in o}
    exp={s['code']:s for s in r['seats']}
    if set(found)!=set(exp):errors.append([r['key'],'seat codes differ'])
    max_error=0;max_yaw=0;max_scale=0
    for code in set(found)&set(exp):
        a=exp[code];o=found[code];xyz=(a['x'],-a['z'],a['y'])
        e=math.sqrt(sum((o.location[j]-xyz[j])**2 for j in range(3)));max_error=max(max_error,e)
        max_yaw=max(max_yaw,abs(o.rotation_euler.z-a['rot_y']))
        max_scale=max(max_scale,abs(o.scale.x-a['render_width']))
        if o.get('model_kind')!=a['model_kind']:errors.append([r['key'],code,'model kind mismatch'])
    cameras=[o for o in bpy.context.scene.objects if o.type=='CAMERA' and 'seat_code' in o]
    for cam in cameras:
        code=cam['seat_code'];a=exp[code];target=(a['x'],-a['z'],a['y']+1.15)
        if math.sqrt(sum((cam.location[j]-target[j])**2 for j in range(3)))>.001:errors.append([r['key'],code,'camera eye shift'])
    if max_error>.001 or max_yaw>.001 or max_scale>.001:errors.append([r['key'],'transform drift'])
    missing=images_ok()
    if missing:errors.append([r['key'],'missing textures',missing])
    checks.append(dict(room=r['key'],seats=len(found),expected=len(exp),max_position_error_m=max_error,max_yaw_error_rad=max_yaw,max_width_scale_error=max_scale,seat_pov_cameras=len(cameras),missing_textures=len(missing)))
    print('ROOM_VERIFIED',json.dumps(checks[-1]),flush=True)
seat_checks=[]
for p in sorted((R/'seats').glob('*.blend')):
    # Read asset metadata plus one real texture path via open; all files must be loadable.
    with bpy.data.libraries.load(str(p),link=False,assets_only=True) as (src,dst):
        assets=[x for x in src.collections if x.startswith('SV_SEAT_')]
        if len(assets)!=1:errors.append([p.name,'marked seat collection count',assets])
        seat_checks.append(dict(file=p.name,marked_collections=len(assets)))
fixture=R/'fixtures'/'SeatVerse_fixture_asset_library.blend'
with bpy.data.libraries.load(str(fixture),link=False,assets_only=True) as (src,dst):
    fixtures=[x for x in src.collections if x.startswith('SV_FIXTURE_')]
if len(fixtures)!=8:errors.append(['fixture kit','expected 8',fixtures])
out={'reference_room_count':len(checks),'total_reference_seats':sum(x['seats'] for x in checks),'expected_total':sum(len(x['seats']) for x in rooms),'room_checks':checks,'seat_blend_files':len(seat_checks),'seat_files':seat_checks,'fixture_collections':fixtures,'errors':errors,'note':'Static Blender verification only; real browser integration, LOD performance, accessibility/safety certification and venue survey not performed.'}
(R/'verification.json').write_text(json.dumps(out,indent=2),encoding='utf-8')
print('FINAL_VERIFICATION',json.dumps({k:v for k,v in out.items() if k not in ('room_checks','seat_files')}),flush=True)
if errors:raise RuntimeError(str(errors))
