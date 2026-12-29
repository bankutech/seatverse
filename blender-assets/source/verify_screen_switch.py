import bpy,json,pathlib,math
R=pathlib.Path(__file__).resolve().parent.parent
formats=json.loads((R/'source/format_reference_layouts.json').read_text(encoding='utf-8'))
checks=[];err=[]
for f in formats:
    p=R/'screens'/f"{f['format']}_screen_module.blend"
    with bpy.data.libraries.load(str(p),link=False,assets_only=True) as (src,dst):
        if 'SV_FORMAT_'+f['format'].upper() not in src.collections:err.append([f['format'],'missing marked collection'])
p=R/'screens'/'SeatVerse_8_Format_Switch_DEMO.blend';bpy.ops.wm.open_mainfile(filepath=str(p),load_ui=False);s=bpy.context.scene;holder=bpy.data.collections['FORMAT_SWITCH__SCRUB_TIMELINE'];seatcol=bpy.data.collections['SEAT_INSTANCES_reference_codes'];baseline={o['seat_code']:tuple(o.location) for o in seatcol.objects if o and 'seat_code' in o}
for idx,f in enumerate(formats):
    frame=1+idx*60;s.frame_set(frame);bpy.context.view_layer.update();active=[]
    for c in holder.children:
        obs=[o for o in c.all_objects if o]
        if any(not o.hide_render for o in obs):active.append(c.name)
    expected='SV_FORMAT_'+f['format'].upper()
    if active!=[expected]:err.append([frame,'active formats',active,expected])
    current={o['seat_code']:tuple(o.location) for o in seatcol.objects if o and 'seat_code' in o}
    if current!=baseline:err.append([frame,'seat positions changed'])
    checks.append({'frame':frame,'format':f['format'],'visible_format_collections':active,'reference_seat_count':len(current),'screen_count':len(f['screens']),'width_m':f['dims']['width'],'height_m':f['dims']['height']})
missing=[i.filepath for i in bpy.data.images if i.source=='FILE' and not i.packed_file and not pathlib.Path(bpy.path.abspath(i.filepath)).is_file()]
if missing:err.append(['missing image textures',missing])
if len(baseline)!=284:err.append(['seat_count',len(baseline)])
result={'format_modules':len(formats),'fixed_reference_seats':len(baseline),'frame_checks':checks,'missing_textures':missing,'errors':err,'reference_only':True,'scope':'Visual format swapping in Blender. Not a live game code integration or certified branded cinema format.'}
(R/'screen_switch_verification.json').write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(result,ensure_ascii=False),flush=True)
if err:raise RuntimeError(str(err))
