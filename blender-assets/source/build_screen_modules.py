import bpy,json,pathlib,sys,math,traceback
from mathutils import Vector
# This standalone script reuses authored primitives, never modifies the application.
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
import build_seatverse_assets as B
R=pathlib.Path(__file__).resolve().parent.parent
formats=json.loads((R/'source/format_reference_layouts.json').read_text(encoding='utf-8'))
SOURCE=R/'textures/seatverse_projection_original.png'
def projected_material(fmt):
    material=B.mat('SV_Original_Projection_'+fmt,(.38,.48,.62),.85,emit=.65)
    nt=material.node_tree;p=nt.nodes.get('Principled BSDF')
    img=bpy.data.images.load(str(SOURCE),check_existing=True);img.colorspace_settings.name='sRGB';texture=nt.nodes.new('ShaderNodeTexImage');texture.image=img;texture.label='Original illustrative screen art; no film footage'
    uv=nt.nodes.new('ShaderNodeTexCoord');nt.links.new(uv.outputs['UV'],texture.inputs['Vector']);nt.links.new(texture.outputs['Color'],p.inputs['Base Color']);nt.links.new(texture.outputs['Color'],p.inputs['Emission Color']);p.inputs['Emission Strength'].default_value=.75
    return material
def module(f):
    key=f['format'];d=f['dims'];col=bpy.data.collections.new('SV_FORMAT_'+key.upper());bpy.context.scene.collection.children.link(col);col.asset_mark()
    col.asset_data.description='Original SeatVerse reference screen + acoustic/environment visual hardware; no certification or actual motion effects. Existing seat anchors must not move.'
    col['format']=key;col['source']='frontend/src/venue-engine/cinemaFormats.ts applyCinemaFormat + cinemaAcousticLayout';col['dimensions_json']=json.dumps(d);col['screen_count']=len(f['screens']);col['reference_only']=True
    m=B.room_materials(key if key in ('standard','imax','dolby','recliner','4dx','screenx') else 'standard');m['screen']=projected_material(key)
    for spec in f['screens']:
        B.screen_mesh(spec,col,m,key)
        if key=='screenx':
            ob=bpy.data.objects.get('Screen '+spec['id'])
            if ob and ob.type=='MESH':
                segment=0 if spec['id']=='screenx-left' else 2 if spec['id']=='screenx-right' else 1
                uv=ob.data.uv_layers.active
                for q in uv.data:q.uv.x=(q.uv.x+segment)/3
    for ac in f['acousticFixtures']:
        role=ac['role'];pos=B.worldpoint(ac['position']);aim=B.worldpoint(ac['aim'])
        parent=B.linkobj('SV_'+ac['id'],None,col,pos);parent.empty_display_size=.12;parent.rotation_euler=(Vector(aim)-Vector(pos)).to_track_quat('-Y','Z').to_euler()
        if role=='front_lcr':dims=(.78,.52,1.6)
        elif role=='subwoofer':dims=(.88,.68,.75)
        elif role=='overhead_atmos':dims=(.48,.57,.40)
        else:dims=(.50,.34,.72)
        w,dep,h=dims
        for name,loc,dim,mat in [('Acoustic speaker cabinet',(0,0,0),dims,m['black']),('Recess grille',(0,-dep/2-.012,0),(w*.88,.024,h*.87),m['metal'])]:
            ob=B.simplebox(col,ac['id']+' '+name,loc,dim,mat,.034);ob.parent=parent
        # Fine, non-busy speaker enclosure detail, port and fasteners. Aim from project data.
        if role in ('front_lcr','subwoofer'):
            obj=B.simplebox(col,ac['id']+' bass port',(0,-dep/2-.024,-h*.32),(w*.66,.024,.065),m['black'],.008);obj.parent=parent
        parent['acoustic_role']=role;parent['reference_position']=ac['position'];parent['reference_aim']=ac['aim'];parent['description']='Geometric speaker placement only; no measured acoustics.'
    if d['fxRig']:
        hw=f['enclosure']['half_width'];hd=f['enclosure']['half_depth'];roof=f['enclosure']['roof_height']
        for sign in (-1,1):
            for j in range(5):
                yy=-hd+3+j*5.6;x=sign*(hw-.48);z=roof*.68
                B.simplebox(col,'4DX-style environmental fixture housing',(x,yy,z),(.38,.96,.45),m['metal'],.07)
                for a in range(5):
                    B.simplebox(col,'Decorative fixture vent',(x-sign*.21,yy-.34+a*.17,z),(.025,.09,.25),m['black'],.02)
                B.simplebox(col,'FX status indicator',(x-sign*.21,yy+.43,z+.12),(.035,.14,.065),m['aisle'],.008)
        col['4DX_limitation']='Illustrative environmental hardware, not motion/water/wind system or certified 4DX experience.'
    if key=='boutique':
        scr=f['screens'][0];center=B.worldpoint(scr['center']);w=scr['width'];h=scr['height']
        for side in (-1,1):
            for j in range(7):
                B.simplebox(col,'Velvet surround drapery fold',(center[0]+side*(w/2+.24+j*.11),center[1]+.04+math.sin(j)*.07,center[2]),(.15,.13,h+.62),m['wall'],.04)
    return col
# Individual modules in the original room world coordinates. Optional rig remains separate.
def standalone():
    for f in formats:
        s=B.ensure_scene('SeatVerse interchangeable format | '+f['format']);c=module(f);rig=B.rig_new('PREVIEW_ONLY');center=B.worldpoint(f['screens'][0]['center']);s.camera=B.cam(rig,'Screen from seating area',(0,-8,4.3),center,62)
        B.light(rig,'Inspection light',(-4,-3,9),center,1300,8,(1,.82,.68));B.render_setup(s,(980,620),12)
        p=R/'screens'/f"{f['format']}_screen_module.blend";B.save(s,p);B.append_log({'type':'screen_module','format':f['format'],'file':str(p.relative_to(R)),'screens':len(f['screens']),'acoustic_fixtures':len(f['acousticFixtures']),'width_m':f['dims']['width'],'height_m':f['dims']['height'],'curvature':f['dims']['curvature']})
        print('BUILT_SCREEN_MODULE',f['format'],flush=True)
def switch_demo():
    base=R/'auditoriums'/'standard_reference_auditorium.blend';bpy.ops.wm.open_mainfile(filepath=str(base),load_ui=False);s=bpy.context.scene;s.name='SeatVerse — one auditorium, eight formats, unchanged seats'
    arch=bpy.data.collections.get('AUDITORIUM_ARCHITECTURE')
    for o in list(arch.all_objects):
        if o is not None and (o.name.startswith('Screen ') or o.name.startswith('ScreenFrame_') or 'Side surround speaker' in o.name or 'Speaker mesh grille' in o.name):o.hide_render=True;o.hide_viewport=True
    holder=B.rig_new('FORMAT_SWITCH__SCRUB_TIMELINE')
    modules=[]
    for idx,f in enumerate(formats):
        p=R/'screens'/f"{f['format']}_screen_module.blend"
        with bpy.data.libraries.load(str(p),link=False,assets_only=True) as (src,dst):
            dst.collections=[x for x in src.collections if x.startswith('SV_FORMAT_')]
        c=dst.collections[0];holder.children.link(c);modules.append(c)
        for im in bpy.data.images:
            if im.source=='FILE':
                candidate=R/'textures'/pathlib.Path(im.filepath.replace('\\','/')).name
                if candidate.exists():im.filepath=str(candidate)
    for idx,f in enumerate(formats):
        fr=1+idx*60;s.timeline_markers.new(f['format'].upper(),frame=fr)
        for k,c in enumerate(modules):
            hidden=k!=idx
            for o in list(c.all_objects):
                o.hide_render=hidden;o.hide_viewport=hidden
                o.keyframe_insert(data_path='hide_render',frame=fr);o.keyframe_insert(data_path='hide_viewport',frame=fr)
    s.frame_start=1;s.frame_end=480;s.frame_set(1);s.render.fps=24;s['format_switch_demo']='Timeline markers switch ONLY screen, acoustic visual fixtures and FX housings. Seat anchors and enclosure remain unchanged. Original illustration, not a film.'
    s['formats_json']=json.dumps([dict(format=f['format'],frame=1+i*60,width=f['dims']['width'],height=f['dims']['height'],screens=len(f['screens'])) for i,f in enumerate(formats)])
    # Keep existing POV_Centre camera.
    seat_count=len(bpy.data.collections['SEAT_INSTANCES_reference_codes'].objects);s['fixed_reference_seat_count']=seat_count
    out=R/'screens'/'SeatVerse_8_Format_Switch_DEMO.blend';B.save(s,out)
    print('SWITCH_DEMO_SAVED',seat_count,flush=True)
    B.append_log({'type':'format_switch_demo','file':str(out.relative_to(R)),'fixed_seat_count':seat_count,'format_count':len(formats),'timeline_frames':[1+i*60 for i in range(len(formats))]})
    # One actual comparison screenshot per requested target using same eye and unchanged seats.
    s.cycles.samples=8;s.render.resolution_x=800;s.render.resolution_y=490;s.render.resolution_percentage=100;s.render.threads_mode='FIXED';s.render.threads=3
    if 'render' in sys.argv:
        for fmt in ('dolby','4dx'):
            idx=next(i for i,f in enumerate(formats) if f['format']==fmt);s.frame_set(1+idx*60);B.preview(s,R/'previews'/f'format_switch_{fmt}_same_seat.png')
    print('SCREEN_FORMAT_BUILD_DONE',flush=True)
if 'switch' not in sys.argv: standalone()
switch_demo()
