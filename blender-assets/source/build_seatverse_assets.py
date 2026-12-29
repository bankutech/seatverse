import bpy, math, json, pathlib, random, sys, traceback
from mathutils import Vector
ROOT=pathlib.Path(__file__).resolve().parent.parent
TEX=ROOT/'textures'
LAYOUT=json.loads((ROOT/'source/reference_layouts.json').read_text(encoding='utf-8-sig'))
# Dimensions directly match frontend/src/three/seatGeometry.ts; author Z-up, front -Y -> glTF +Z.
STYLES={
'standard':(.48,.42,.12,.45,.48,.12,-.14,.265,.34,.48,.76,False),
'premium':(.52,.45,.15,.48,.53,.15,-.16,.29,.36,.49,.78,False),
'recliner':(.58,.48,.17,.54,.57,.17,-.24,.32,.4,.50,.80,True),
'vip':(.68,.53,.20,.63,.66,.20,-.29,.375,.44,.52,.84,True),
'theatre':(.46,.40,.12,.44,.52,.12,-.10,.255,.32,.47,.75,False),
'concert':(.46,.39,.10,.43,.43,.10,-.12,.255,.31,.46,.71,False),
'transfer':(.46,.40,.115,.435,.49,.12,-.10,.25,.33,.47,.74,False),
'accessible':(.59,.45,.15,.55,.52,.14,-.12,.335,.35,.49,.77,False)}
def mat(name,c,rough=.65,metal=0,tex=None,emit=0,normal_strength=.33):
    m=bpy.data.materials.get(name)
    if m:return m
    m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*c,1);n=m.node_tree.nodes;l=m.node_tree.links;p=n.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*c,1);p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=metal
    if emit:p.inputs['Emission Color'].default_value=(*c,1);p.inputs['Emission Strength'].default_value=emit
    if tex:
        uv=n.new('ShaderNodeTexCoord')
        for key in ['nor_gl','rough']:
            f=TEX/(tex+'_'+key+'.jpg')
            if not f.exists():continue
            im=bpy.data.images.load(str(f),check_existing=True);im.colorspace_settings.name='Non-Color'
            # Files saved in seats/auditoriums/fixtures: shared texture directory is one level above.
            im.filepath='//../textures/'+f.name
            t=n.new('ShaderNodeTexImage');t.image=im;t.extension='REPEAT';l.new(uv.outputs['UV'],t.inputs['Vector'])
            if key=='nor_gl':
                nm=n.new('ShaderNodeNormalMap');nm.inputs['Strength'].default_value=normal_strength;l.new(t.outputs['Color'],nm.inputs['Color']);l.new(nm.outputs['Normal'],p.inputs['Normal'])
            else:l.new(t.outputs['Color'],p.inputs['Roughness'])
    return m
def palette(kind):
    colors={'standard':(.27,.016,.033),'premium':(.35,.025,.047),'recliner':(.14,.08,.055),'vip':(.21,.12,.055),'theatre':(.37,.025,.045),'concert':(.025,.08,.13),'transfer':(.28,.021,.035),'accessible':(.10,.12,.15)}
    leather=kind in ('vip','recliner');tex='fabric_leather_01' if leather else 'fabric_pattern_05'
    return {'upholstery':mat('SV_upholstery_'+kind,colors[kind],.78 if leather else .93,tex=tex),'seam':mat('SV_tailored_piping_'+kind,tuple(c*.65 for c in colors[kind]),.8,tex=tex),'shell':mat('SV_injection_moulded_polymer',(.027,.031,.041),.42),'hardware':mat('SV_powder_coated_steel',(.055,.06,.068),.43,.43),'cupholders':mat('SV_satin_anodised_cupholder',(.055,.066,.076),.28,.68),'inside':mat('SV_cup_recess',(.013,.015,.019),.68),'thread':mat('SV_thread_'+kind,tuple(min(1,c*1.38+.015) for c in colors[kind]),.85),'accent':mat('SV_accessibility_marker',(.72,.46,.12),.65)}
class Batch:
    def __init__(self):self.b={}
    def add(self,key,v,f,smooth=False):
        vertices,faces,flags=self.b.setdefault(key,([],[],[]));off=len(vertices);vertices.extend(v);faces.extend(tuple(off+j for j in i) for i in f);flags.extend([smooth]*len(f))
    def loft(self,key,loc,w,d,h,rx=0,n=28,profile=None,expo=.48,smooth=True):
        profile=profile or [(-.5,.73),(-.43,.88),(-.25,.98),(.05,1),(.30,.96),(.46,.83),(.5,.62)]
        v=[];f=[];co=math.cos(rx);si=math.sin(rx)
        for z,sc in profile:
            for j in range(n):
                a=math.tau*j/n;x=w*.5*sc*math.copysign(abs(math.cos(a))**expo,math.cos(a));y=d*.5*sc*math.copysign(abs(math.sin(a))**expo,math.sin(a));zz=h*z
                v.append((loc[0]+x,loc[1]+y*co-zz*si,loc[2]+y*si+zz*co))
        for k in range(len(profile)-1):
            for j in range(n):
                a=k*n+j;b=k*n+(j+1)%n;f.append((a,b,b+n,a+n))
        f += [tuple(reversed(range(n))),tuple((len(profile)-1)*n+j for j in range(n))]
        self.add(key,v,f,smooth)
    def box(self,key,loc,dim,rx=0):
        self.loft(key,loc,*dim,rx=rx,n=8,profile=[(-.5,.95),(-.43,1),(.43,1),(.5,.95)],expo=.23,smooth=False)
    def tube(self,key,a,b,r1,r2=None,n=10):
        a,b=Vector(a),Vector(b);axis=b-a
        if axis.length<1e-8:return
        r2=r1 if r2 is None else r2;w=axis.normalized();u=w.cross(Vector((0,0,1)))
        if u.length<.01:u=w.cross(Vector((0,1,0)))
        u.normalize();v=w.cross(u).normalized()
        verts=[tuple(c+(u*math.cos(j*math.tau/n)+v*math.sin(j*math.tau/n))*r) for c,r in ((a,r1),(b,r2)) for j in range(n)]
        faces=[tuple(reversed(range(n))),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
        self.add(key,verts,faces,True)
    def cup(self,x,y,z,n=24):
        # Hollow lathed cup recess; real interior bottom, outer shell, rim and inward taper.
        prof=[(.033,z-.070),(.036,z-.065),(.042,z-.053),(.047,z-.005),(.048,z),(.043,z+.005),(.037,z+.003),(.035,z-.057),(.030,z-.064)]
        verts=[(x+r*math.cos(i*math.tau/n),y+r*math.sin(i*math.tau/n),h) for r,h in prof for i in range(n)]
        faces=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(prof)-1) for i in range(n)]
        faces += [tuple(reversed(range(n))),tuple((len(prof)-1)*n+i for i in range(n))]
        self.add('cupholders',verts,faces,True)
    def seam(self,key,loc,w,d,z,rx=0,n=24,expo=.46,r=.0018,sc=.86,stitches=False):
        co=math.cos(rx);si=math.sin(rx);pts=[]
        for j in range(n+1):
            a=j*math.tau/n;x=w*.5*sc*math.copysign(abs(math.cos(a))**expo,math.cos(a));y=d*.5*sc*math.copysign(abs(math.sin(a))**expo,math.sin(a))
            pts.append(Vector((loc[0]+x,loc[1]+y*co-z*si,loc[2]+y*si+z*co)))
        for a,b in zip(pts,pts[1:]):
            if stitches:self.tube(key,a.lerp(b,.12),a.lerp(b,.8),r,n=4)
            else:self.tube(key,a,b,r,n=5)
    def finish(self,col,mats,prefix):
        counts={}
        for key,(v,f,flags) in self.b.items():
            me=bpy.data.meshes.new(prefix+'_'+key);me.from_pydata(v,[],f);me.update()
            ob=bpy.data.objects.new(prefix+'_'+key,me);col.objects.link(ob);me.materials.append(mats[key])
            uv=me.uv_layers.new(name='SurfaceUV')
            scale=.18 if key in ('upholstery','seam','thread') else .5
            for poly,smooth in zip(me.polygons,flags):
                poly.use_smooth=smooth;axis=max(range(3),key=lambda a:abs(poly.normal[a]));axes=((1,2),(0,2),(0,1))[axis]
                for li in poly.loop_indices:
                    p=me.vertices[me.loops[li].vertex_index].co;uv.data[li].uv=(p[axes[0]]/scale,p[axes[1]]/scale)
            counts[key]={'vertices':len(v),'triangles':sum(max(0,len(i)-2) for i in f)}
        return counts
def make_seat(kind,low=False):
    w,d,h,bw,bh,bd,tilt,arm,al,sy,by,recl=STYLES[kind]
    code=f'SV_SEAT_{kind.upper()}_'+('LOD1' if low else 'LOD0')
    col=bpy.data.collections.new(code);mats=palette(kind);b=Batch();n=12 if low else 32;rn=6 if low else 12
    if kind=='accessible':
        b.box('upholstery',(0,-.06,.024),(.84,1.12,.035))
        b.box('accent',(0,-.65,.014),(.85,.16,.021))
        for x in (-.445,.445):b.box('shell',(x,-.06,.032),(.046,1.05,.058))
        for y in (-.16,.28):b.tube('hardware',(.445,y,.04),(.445,y,.65),.018,n=rn)
        b.loft('shell',(.445,.06,.68),.067,.56,.052,n=n)
        b.loft('upholstery',(0,.44,.46),.66,.34,.08,rx=math.pi/2,n=n)
        b.cup(.445,-.15,.708,12 if low else 24)
    else:
        prof=[(-.5,.80),(-.30,.96),(.15,1),(.5,.72)] if low else None
        b.loft('upholstery',(0,-.025,sy),w,d,h,n=n,profile=prof)
        rx=math.pi/2+tilt
        b.loft('upholstery',(0,.20,by),bw,bh,bd,rx,n=n,profile=prof)
        b.loft('shell',(0,.285,by-.005),bw*1.04,bh*1.02,.062,rx,n=n,profile=prof)
        if not low:
            b.seam('seam',(0,-.025,sy),w,d,h*.40,n=26,r=.0017);b.seam('thread',(0,-.025,sy),w,d,h*.44,n=36,r=.00085,stitches=True,sc=.79)
            b.seam('seam',(0,.20,by),bw,bh,bd*.42,rx,n=30,r=.0018)
            b.seam('thread',(0,.20,by),bw,bh,bd*.43,rx,n=42,r=.0008,stitches=True,sc=.79)
        b.box('hardware',(0,-.012,.029),(w*.76,.27,.042))
        b.tube('hardware',(0,-.015,.05),(0,.025,.40),.046,.034,n=rn)
        b.box('hardware',(0,.015,sy-.08),(w*.91,.33,.055))
        sides=(-1,) if kind=='transfer' else (-1,1)
        for side in sides:
            x=side*(.222 if kind=='transfer' else arm)
            b.tube('hardware',(x,-.02,.07),(x,.065,.53),.021,.019,n=rn)
            b.tube('hardware',(x,.065,.53),(x,.075,.635),.019,.024,n=rn)
            b.loft('shell',(x,.065,.665),.067,al*.62,.064,n=n,profile=prof)
            b.cup(x,-.083,.704,12 if low else 28)
            if not low:
                b.tube('hardware',(x-.016,.08,sy-.025),(x+.016,.08,sy-.025),.031,n=rn)
                for dy in (-.09,.09):
                    b.tube('cupholders',(side*w*.32,dy,.051),(side*w*.32,dy,.058),.010,n=8)
            if recl:b.loft('shell',(side*w*.46,.018,.28),.067,.43,.31,n=n,profile=prof)
            if kind=='theatre':b.loft('shell',(side*(arm+.006),.02,.33),.028,.29,.31,n=n,profile=prof)
        if kind=='premium':b.loft('upholstery',(0,.102,by-.10),bw*.72,.15,.07,math.pi/2,n=n,profile=prof)
        if kind=='vip':b.loft('upholstery',(0,.108,by+.17),bw*.81,.14,.10,math.pi/2+tilt,n=n,profile=prof)
        if recl:
            b.loft('upholstery',(0,-.38,.32),w*.86,.25,.102,n=n,profile=prof)
            for s in (-1,1):
                b.tube('hardware',(s*.18,-.11,.18),(s*.18,-.37,.27),.015,n=rn)
                b.tube('hardware',(s*.18,-.37,.27),(s*.18,-.48,.27),.015,n=rn)
        if not low:
            # Blank back plate; seat number is runtime's existing label, not baked to model.
            b.box('cupholders',(0,.285,by+.13),(.156,.035,.064),rx=tilt)
    stats=b.finish(col,mats,code);col.asset_mark();col.asset_data.description='Original SeatVerse visual asset. Metres, floor pivot, front Blender -Y / glTF +Z. Preserve runtime seat identity.'
    col['kind']=kind;col['detail']='LOD1' if low else 'LOD0';col['source_dimensions']='frontend/src/three/seatGeometry.ts';col['pivot']='floor at (0,0,0)';col['mesh_stats_json']=json.dumps(stats)
    return col,stats
def ensure_scene(name):
    bpy.ops.wm.read_factory_settings(use_empty=True);s=bpy.context.scene;s.name=name;s.unit_settings.system='METRIC';s.unit_settings.scale_length=1;return s
def link_collection(c):bpy.context.scene.collection.children.link(c)
def rig_new(name):
    c=bpy.data.collections.new(name);link_collection(c);return c
def linkobj(name,data,col,loc):
    o=bpy.data.objects.new(name,data);col.objects.link(o);o.location=loc;return o
def cam(col,name,loc,target,fov=62):
    d=bpy.data.cameras.new(name);d.sensor_fit='VERTICAL';d.sensor_height=24;d.lens=12/math.tan(math.radians(fov/2));d.clip_start=.03;d.clip_end=200;o=linkobj(name,d,col,loc);o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler();return o
def light(col,name,loc,target,power,size,color=(1,.82,.64)):
    d=bpy.data.lights.new(name,'AREA');d.energy=power;d.shape='DISK';d.size=size;d.color=color;o=linkobj(name,d,col,loc);o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler();return o
def simplebox(col,name,loc,dim,material,bevel=.0):
    x,y,z=[v/2 for v in dim];v=[(-x,-y,-z),(x,-y,-z),(x,y,-z),(-x,y,-z),(-x,-y,z),(x,-y,z),(x,y,z),(-x,y,z)];f=[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    me=bpy.data.meshes.new(name);me.from_pydata(v,[],f);me.update();o=linkobj(name,me,col,loc);me.materials.append(material)
    uv=me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        a=max(range(3),key=lambda j:abs(p.normal[j]));axes=((1,2),(0,2),(0,1))[a]
        for i in p.loop_indices:
            co=me.vertices[me.loops[i].vertex_index].co;uv.data[i].uv=(co[axes[0]],co[axes[1]])
    if bevel:
        b=o.modifiers.new('Realistic edge radius','BEVEL');b.width=bevel;b.segments=3;o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return o
def txt(col,name,label,loc,size,material,rot=(math.pi/2,0,0)):
    cu=bpy.data.curves.new(name,'FONT');cu.body=label;cu.align_x='CENTER';cu.align_y='CENTER';cu.size=size;cu.extrude=.001;cu.materials.append(material);o=linkobj(name,cu,col,loc);o.rotation_euler=rot;return o
def render_setup(s,res=(1000,640),samples=16):
    s.render.engine='CYCLES';s.cycles.device='CPU';s.cycles.samples=samples;s.cycles.use_denoising=True;s.render.threads_mode='FIXED';s.render.threads=4
    s.render.resolution_x,s.render.resolution_y=res;s.render.resolution_percentage=100;s.render.image_settings.file_format='PNG';s.view_settings.view_transform='AgX'
    world=bpy.data.worlds.new('Dark neutral studio');world.use_nodes=True;world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.48,.51,.60,1);world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.12;s.world=world
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                sp=area.spaces.active;sp.shading.type='SOLID';sp.shading.color_type='MATERIAL';sp.overlay.show_overlays=False;sp.region_3d.view_perspective='CAMERA'
def save(s,p):
    if p.exists():raise ValueError('Refusing to overwrite '+str(p))
    # Make relative images resolvable even before first save in this folder.
    for img in bpy.data.images:
        if img.source=='FILE':
            q=TEX/pathlib.Path(img.filepath.replace('\\','/')).name
            if q.is_file():img.filepath=str(q)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(p),compress=True,relative_remap=True)
    if not p.exists():raise RuntimeError('Save failed')
def preview(s,p):
    s.render.filepath=str(p);bpy.ops.render.render(write_still=True)
def append_log(record):
    with (ROOT/'build_manifest.jsonl').open('a',encoding='utf-8') as f:f.write(json.dumps(record,ensure_ascii=False)+'\n')
def seat_files():
    for k in STYLES:
        for low in (False,True):
            s=ensure_scene('SeatVerse '+k+' '+('LOD1' if low else 'LOD0'));col,stats=make_seat(k,low);link_collection(col)
            s['model_kind']=k;s['LOD']='LOD1' if low else 'LOD0';s['forward_blender']='-Y';s['forward_gltf']='+Z'
            # Ground and studio lighting not in reusable collection.
            rig=rig_new('PREVIEW_ONLY');floor=mat('SV_studio_floor',(.065,.065,.072),.78);simplebox(rig,'Preview floor',(0,0,-.055),(5,5,.10),floor)
            s.camera=cam(rig,'Product 3/4',(1.6,-2.1,1.35),(0,0,.48),37)
            light(rig,'Large key',(-1.6,-1.9,2.1),(0,0,.55),180,2);light(rig,'Cool rim',(1.4,1.5,2.0),(0,0,.55),130,1.5,(.76,.85,1));light(rig,'Fill',(1.1,-1.6,1.5),(0,0,.60),75,1.4,(1,1,1))
            render_setup(s,(800,650),20)
            p=ROOT/'seats'/f"seat_{k}_{'lod1' if low else 'lod0'}.blend"
            save(s,p);record={'type':'seat','kind':k,'lod':1 if low else 0,'file':str(p.relative_to(ROOT)),'mesh_groups':stats,'triangles':sum(x['triangles'] for x in stats.values())};append_log(record);print('BUILT_SEAT',json.dumps(record),flush=True)
            if not low and k in ('standard','vip','recliner','accessible'):preview(s,ROOT/'previews'/f'seat_{k}.png')
def worldpoint(v):return (float(v[0]),-float(v[2]),float(v[1]))
def room_materials(key):
    colors={'standard':(.18,.027,.052),'imax':(.035,.078,.12),'dolby':(.032,.036,.044),'recliner':(.19,.08,.045),'4dx':(.045,.08,.12),'screenx':(.045,.065,.105)}
    return {'carpet':mat('SV_dark_woven_carpet_'+key,(.055,.043,.059),.94,tex='fabric_pattern_05',normal_strength=.4),'wall':mat('SV_acoustic_felt_'+key,colors[key],.92,tex='fabric_pattern_05'),'black':mat('SV_charcoal_mask',(.012,.014,.019),.92),'metal':mat('SV_blackened_metal',(.045,.054,.067),.35,.5),'brass':mat('SV_satin_bronze_trim',(.35,.17,.058),.38,.7),'wood':mat('SV_warm_walnut',(.24,.11,.05),.62,tex='wood_floor'),'screen':mat('SV_projection_surface',(.57,.65,.73),.94,emit=.38),'aisle':mat('SV_amber_step_emitter',(.95,.55,.16),.45,emit=2.8),'exit':mat('SV_exit_indicator',(.09,.65,.24),.5,emit=1.8),'white':mat('SV_exit_text',(.95,.98,.91),.55,emit=.6),'ceiling':mat('SV_ceiling_felt',(.04,.045,.056),.93,tex='fabric_pattern_05'),'door':mat('SV_acoustic_door',(.055,.051,.061),.6)}
def screen_mesh(s,col,m,format_key):
    c=Vector(worldpoint(s['center']));normal=Vector(worldpoint(s['normal'])).normalized();up=Vector((0,0,1));right=normal.cross(up).normalized()
    width=float(s['width']);h=float(s['height']);curve=float(s.get('curvature',0) or 0);n=48 if curve else 1
    verts=[];faces=[]
    for j in range(n+1):
        t=-1+2*j/n
        for z in (-h/2,h/2):verts.append(tuple(c+right*(t*width/2)+up*z+normal*(curve*t*t+.025)))
    for j in range(n):faces.append((2*j,2*j+1,2*j+3,2*j+2))
    mesh=bpy.data.meshes.new(s['id']+'_surface');mesh.from_pydata(verts,[],faces);mesh.update();ob=linkobj('Screen '+s['id'],mesh,col,(0,0,0));mesh.materials.append(m['screen'])
    uv=mesh.uv_layers.new(name='UVMap')
    for p in mesh.polygons:
        for li in p.loop_indices:
            idx=mesh.loops[li].vertex_index;uv.data[li].uv=(idx//2/n,idx%2)
    ob['screen_spec']=json.dumps(s);ob['reference_only']=True
    # Framing follows actual curvature. No non-source film artwork.
    frame=Batch()
    for z in (-h/2-.085,h/2+.085):
        for j in range(n):
            t0=-1+2*j/n;t1=-1+2*(j+1)/n;frame.tube('frame',c+right*(t0*width/2)+up*z+normal*curve*t0*t0,c+right*(t1*width/2)+up*z+normal*curve*t1*t1,.095,n=8)
    for t in (-1,1):frame.tube('frame',c+right*t*(width/2+.08)-up*(h/2+.08)+normal*curve,c+right*t*(width/2+.08)+up*(h/2+.08)+normal*curve,.085,n=8)
    frame.finish(col,{'frame':m['black']},'ScreenFrame_'+s['id'])
def room_file(room):
    key=room['key'];cfg=room['config'];s=ensure_scene('SeatVerse | '+room['label']);s['reference_room_id']=key;s['note']='Exact generated reference seat anchors, original illustrative room materials; not surveyed real venue, not booking inventory.'
    seats_col=rig_new('SEAT_INSTANCES_reference_codes');architecture=rig_new('AUDITORIUM_ARCHITECTURE');rig=rig_new('CAMERAS_AND_LIGHTS');m=room_materials(key);enc=cfg['enclosure'];hw=float(enc['half_width']);hd=float(enc['half_depth']);roof=float(enc['roof_height']);wh=float(enc['wall_height'])
    # Shared geometry instances: one prototype per fitted seat type. The API generated position is preserved.
    prototypes={}
    for seat in room['seats']:
        k=seat['model_kind']
        if k not in prototypes:prototypes[k]=make_seat(k,False)[0]
        o=linkobj('SV_'+seat['code'],None,seats_col,worldpoint((seat['x'],seat['y'],seat['z'])));o.instance_type='COLLECTION';o.instance_collection=prototypes[k];o.rotation_euler.z=seat['rot_y'];o.scale.x=seat['render_width'];o['seat_code']=seat['code'];o['section_code']=seat['section_code'];o['row_label']=seat['row_label'];o['seat_number']=seat['seat_number'];o['model_kind']=k;o['reference_coordinates_m']=[seat['x'],seat['y'],seat['z']];o['rot_y']=seat['rot_y'];o['reference_accessible_flag']=seat['accessible']
    simplebox(architecture,'Base concrete slab',(0,0,-.16),(hw*2,hd*2,.30),m['black'])
    simplebox(architecture,'Base carpet',(0,0,.015),(hw*2-.45,hd*2-.45,.035),m['carpet'])
    # Platform surfaces sit precisely beneath seat anchor Y; individual row depth and height from config.
    specmap={sec['code']:sec for lev in cfg['levels'] for sec in lev['sections']}
    rows={}
    for seat in room['seats']:rows.setdefault((seat['section_code'],seat['row_index']),[]).append(seat)
    for (sec,r),items in rows.items():
        sp=specmap[sec];xlo=min(q['x'] for q in items)-sp['seat_pitch']/2;xhi=max(q['x'] for q in items)+sp['seat_pitch']/2;y=-items[0]['z'];top=items[0]['y'];d=sp['row_depth']
        simplebox(architecture,f'{sec} row {r+1:02d} riser',((xlo+xhi)/2,y,top/2),(xhi-xlo,d,top),m['carpet'],.012)
        for x in (xlo+.16,xhi-.16):
            simplebox(architecture,'Row-end aisle luminaire',(x,y+d*.49,top-.024),(.24,.044,.034),m['aisle'],.005)
        simplebox(architecture,'Step nosing',((xlo+xhi)/2,y+d*.49,top-.021),(xhi-xlo,.045,.035),m['metal'],.007)
    # Continuous central and side walking aisles; intermediate risers and warm step-edge markings.
    for sec in ('L','R'):
        sp=specmap.get(sec);center=specmap.get('C')
        if not sp or not center:continue
        for r in range(sp['rows']):
            left=rows.get((sec,r));middle=rows.get(('C',r))
            if not left or not middle:continue
            left_x=[q['x'] for q in left];mid_x=[q['x'] for q in middle]
            if sec=='L':a=max(left_x)+sp['seat_pitch']/2;b=min(mid_x)-center['seat_pitch']/2
            else:a=max(mid_x)+center['seat_pitch']/2;b=min(left_x)-sp['seat_pitch']/2
            width=b-a
            if width<.22:continue
            cy=-(left[0]['z']+middle[0]['z'])/2;depth=min(sp['row_depth'],center['row_depth']);top=min(left[0]['y'],middle[0]['y']);rise=min(sp['row_rise'],center['row_rise'])
            for j in range(2):
                z=max(.05,top-rise+rise*(j+1)/2);yy=cy+depth*.25-j*depth*.5
                simplebox(architecture,f'{sec} aisle step {r+1}.{j+1}',((a+b)/2,yy,z/2),(width,depth/2,z),m['carpet'],.012)
                simplebox(architecture,'Low aisle safety light',(a+.08,yy+depth*.248,z-.021),(.13,.045,.032),m['aisle'],.008)
    # Enclosure shell with visible framed exits (illustrative placements, not life-safety certification).
    for sign in (-1,1):
        simplebox(architecture,'Acoustic side wall',(sign*hw,0,wh/2),(.25,hd*2,wh),m['black'])
        if key!='screenx':
            for j in range(max(4,int((hd*2-4)/2.2))):
                y=-hd+2.0+j*2.2;x=sign*(hw-.22)
                simplebox(architecture,'Textured acoustic wall panel',(x,y,wh*.51),(.19,1.90,wh*.62),m['wall'],.035)
                simplebox(architecture,'Bronze vertical joint',(x-sign*.13,y-1.01,wh*.51),(.066,.075,wh*.62),m['brass'],.012)
                simplebox(architecture,'Low glare wall wash',(x-sign*.16,y,wh*.74),(.085,1.72,.08),m['aisle'],.01)
                if j%3==1:
                    sy=wh*.65;simplebox(architecture,'Angled side surround speaker',(sign*(hw-.48),y,sy),(.38,.67,.93),m['black'],.045);simplebox(architecture,'Speaker mesh grille',(sign*(hw-.72),y,sy),(.025,.58,.80),m['metal'],.015)
        else:
            for j in range(5):
                y=hd*.2-j*2.45;simplebox(architecture,'Peripheral screen support strip',(sign*(hw-.18),y,wh*.26),(.10,.07,wh*.28),m['metal'],.02)
    simplebox(architecture,'Front absorptive backing wall',(0,hd,wh*.5),(hw*2,.23,wh),m['black'])
    simplebox(architecture,'Rear insulated wall panel above exits',(0,-hd,wh/2+1.35),(hw*2,.25,wh-2.7),m['wall'])
    # Rear door gaps remain visible; doors and jambs are illustrative.
    for sign in (-1,1):
        x=sign*(hw-2.15);base=max(q['y'] for q in room['seats'] if q['section_code']==('L' if sign<0 else 'R'))
        # Set door threshold close to rear seating platform datum; no claim of code-compliance.
        simplebox(architecture,'Rear aisle platform',(x,-hd+.9,base/2),(2.25,1.5,base),m['carpet'])
        simplebox(architecture,'Rear exit acoustic door',(x,-hd+.11,base+1.18),(1.24,.15,2.3),m['door'],.025)
        for sx in (-1,1):simplebox(architecture,'Exit jamb',(x+sx*.68,-hd+.17,base+1.2),(.10,.18,2.4),m['brass'],.025)
        simplebox(architecture,'Exit header',(x,-hd+.17,base+2.4),(1.46,.20,.12),m['brass'],.025)
        simplebox(architecture,'Push bar',(x,-hd+.24,base+1.07),(.75,.10,.07),m['metal'],.025)
        simplebox(architecture,'Illuminated exit marker',(x,-hd+.25,base+2.65),(.75,.08,.30),m['exit'],.016)
        txt(architecture,'EXIT lettering','EXIT',(x,-hd+.305,base+2.65),.18,m['white'],(math.pi/2,0,math.pi))
    # Ceiling cloud and speaker/lighting fixtures, with house states represented in lighting rig.
    simplebox(architecture,'Ceiling shell',(0,0,roof+.11),(hw*2,hd*2,.20),m['black'])
    for j in range(max(5,int(hd*2/3.2))):
        y=-hd+1.5+j*3.2
        simplebox(architecture,'Acoustic ceiling cloud',(0,y,roof-.22),(hw*1.68,2.55,.16),m['ceiling'],.045)
        for sign in (-1,1):
            simplebox(architecture,'Recessed indirect ceiling strip',(sign*hw*.76,y,roof-.34),(.12,1.7,.045),m['aisle'],.012)
            if key in ('imax','dolby','4dx','screenx'):
                simplebox(architecture,'Overhead surround speaker pod',(sign*hw*.53,y,roof-.72),(.55,.74,.47),m['black'],.06)
    for screen in cfg['screens']:screen_mesh(screen,architecture,m,key)
    scr=cfg['screens'][0];screen_center=worldpoint(scr['center'])
    # Frontal platform left clear of rows and screen face.
    stage_y=hd-2.1
    simplebox(architecture,'Front projection apron',(0,stage_y,.12),(hw*1.77,2.8,.24),m['wood'],.035)
    if key=='4dx':
        for sign in (-1,1):
            for j in range(6):
                y=-hd+3+j*4.4;simplebox(architecture,'Decorative FX gantry housing',(sign*(hw-.52),y,wh*.70),(.45,.8,.42),m['metal'],.055)
    for y in (-hd*.58,0,hd*.57):
        light(rig,'Soft house architectural light',(0,y,roof-.55),(0,y,2),1150,6,(1,.75,.50))
    for sign in (-1,1):light(rig,'Subtle wall wash',(sign*(hw-1),0,wh*.74),(0,0,2),520,4,(1,.54,.29))
    light(rig,'Screen bounce',(screen_center[0],screen_center[1]-1.0,screen_center[2]),(0,0,1.5),2200,8,(.63,.75,1))
    # Camera per actual chosen seat. Preserve exact eye height and target. No invented surveyed view.
    mid=[q for q in room['seats'] if q['section_code']=='C']
    def pick(items,row):return min((z for z in items if z['row_index']==row),key=lambda a:abs(a['x']))
    front=pick(mid,min(q['row_index'] for q in mid));middle=pick(mid,max(q['row_index'] for q in mid)//2);rear=pick(mid,max(q['row_index'] for q in mid))
    side=min(room['seats'],key=lambda q:abs(q['row_index']-middle['row_index'])+abs(q['x']+hw*.70)*.2)
    cameras=[]
    for n,q in [('Front',front),('Centre',middle),('Rear',rear),('Side',side)]:
        pos=worldpoint((q['x'],q['y']+1.15,q['z']));camera=cam(rig,'POV_'+n+'_'+q['code'],pos,screen_center,62);camera['seat_code']=q['code'];camera['eye_height_m']=1.15;camera['reference_only']=True;cameras.append(camera)
    overview=cam(rig,'Editorial overview',(0,hd-4.4,3.7),(0,-hd*.55,3.8),65)
    s.camera=cameras[1];render_setup(s,(1050,640),16)
    p=ROOT/'auditoriums'/f'{key}_reference_auditorium.blend';save(s,p)
    record={'type':'auditorium','key':key,'file':str(p.relative_to(ROOT)),'seats':len(room['seats']),'camera_seat_codes':[c['seat_code'] for c in cameras],'units':'meters','eye_height_m':1.15,'vertical_fov_deg':62,'geometry_source':room['source'],'reference_only':True}
    append_log(record);print('BUILT_ROOM',json.dumps(record),flush=True)
    # Two useful real renders, front-of-house looking back and true centre-row POV.
    if key in ('standard','recliner','imax','screenx'):
        preview(s,ROOT/'previews'/f'{key}_centre_seat_pov.png')
    if key in ('standard','recliner'):
        s.camera=overview;preview(s,ROOT/'previews'/f'{key}_auditorium_overview.png')
def fixture_kit():
    s=ensure_scene('SeatVerse reusable cinema fixture kit');metal=mat('SV_fixture_black_metal',(.043,.052,.066),.42,.35);felt=mat('SV_fixture_acoustic',(.15,.033,.055),.94,tex='fabric_pattern_05');lightmat=mat('SV_fixture_warm_LED',(.9,.54,.19),.45,emit=2);green=mat('SV_fixture_exit_glow',(.09,.66,.24),.45,emit=1);black=mat('SV_fixture_grille',(.018,.022,.025),.6);wood=mat('SV_fixture_walnut',(.27,.12,.04),.55,tex='wood_floor')
    def group(name,x):
        c=bpy.data.collections.new(name);link_collection(c);c.asset_mark();c.asset_data.description='Original metre-scale standalone visual fixture, align to venue geometry';return c
    c=group('SV_FIXTURE_surround_speaker',0);simplebox(c,'Speaker enclosure',(0,0,.54),(.52,.34,1.05),metal,.042);simplebox(c,'Acoustic grille',(0,-.181,.54),(.44,.025,.94),black,.012)
    for z in (.30,.69):
        mesh=bpy.data.meshes.new('Driver');n=32;v=[(.13*math.cos(i*math.tau/n),-.196,z+.13*math.sin(i*math.tau/n)) for i in range(n)];mesh.from_pydata(v,[],[tuple(range(n))]);o=linkobj('Speaker driver',mesh,c,(0,0,0));mesh.materials.append(metal)
    c=group('SV_FIXTURE_acoustic_panel',0);simplebox(c,'Fibrous acoustic panel',(0,0,.9),(1.2,.16,1.8),felt,.045);simplebox(c,'Top finishing rail',(0,.012,1.78),(1.23,.20,.04),wood,.01)
    c=group('SV_FIXTURE_aisle_light',0);simplebox(c,'Recessed light housing',(0,0,.045),(.25,.07,.09),metal,.012);simplebox(c,'Low amber step lens',(0,-.042,.047),(.20,.012,.036),lightmat,.005)
    c=group('SV_FIXTURE_exit_door',0);simplebox(c,'Sound rated door panel visual',(0,0,1.12),(1.16,.10,2.24),metal,.035)
    for x in (-.64,.64):simplebox(c,'Door jamb',(x,0,1.16),(.095,.19,2.32),wood,.015)
    simplebox(c,'Door frame header',(0,0,2.31),(1.36,.19,.1),wood,.015);simplebox(c,'Crash bar visual',(0,-.09,1.07),(.72,.065,.07),metal,.02);simplebox(c,'Exit indicator',(0,-.06,2.48),(.62,.10,.24),green,.012)
    c=group('SV_FIXTURE_projector',0);simplebox(c,'Projection housing',(0,0,.25),(.68,.76,.48),metal,.055);simplebox(c,'Lens housing',(0,-.39,.25),(.22,.17,.22),black,.045)
    for z in range(6):simplebox(c,'Ventilation slot',(.35,.03,.08+z*.06),(.015,.58,.022),black,.004)
    c=group('SV_FIXTURE_ceiling_baffle',0);simplebox(c,'Acoustic ceiling baffle',(0,0,.05),(2.2,1.1,.10),felt,.025);simplebox(c,'Thin LED strip',(0,-.47,-.016),(1.9,.048,.035),lightmat,.007)
    c=group('SV_FIXTURE_lobby_reception_counter',0);simplebox(c,'Wood fluted reception desk',(0,0,.56),(2.4,.75,1.12),wood,.08);simplebox(c,'Countertop',(0,0,1.15),(2.5,.81,.09),metal,.045)
    for x in range(22):simplebox(c,'Vertical fluted wood slat',(-1.1+x*.105,-.40,.55),(.056,.045,1.02),wood,.013)
    c=group('SV_FIXTURE_queue_stanchion',0);simplebox(c,'Heavy base',(0,0,.018),(.34,.34,.036),metal,.05);simplebox(c,'Post',(0,0,.49),(.065,.065,.94),metal,.025);simplebox(c,'Belt dispenser',(0,0,.95),(.11,.13,.14),black,.035)
    # Separate collections all at origin for reuse, no staged arrangement needed.
    render_setup(s,(900,650),12);rig=rig_new('PREVIEW_ONLY');s.camera=cam(rig,'Fixture camera',(4,-5,3),(0,0,1),45);light(rig,'Fixture light',(-3,-4,5),(0,0,1),450,4)
    p=ROOT/'fixtures'/'SeatVerse_fixture_asset_library.blend';save(s,p);append_log({'type':'fixture_kit','file':str(p.relative_to(ROOT)),'asset_count':8});print('BUILT_FIXTURES',flush=True)
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['all']
mode=args[0]
if mode in ('all','seats'):seat_files()
if mode in ('all','rooms'):
    for r in LAYOUT:
        try:room_file(r)
        except Exception as e:print('ROOM_ERROR',r['key'],traceback.format_exc(),flush=True);append_log({'type':'error','key':r['key'],'reason':str(e)})
if mode in ('all','fixtures'):fixture_kit()
print('SEATVERSE_ASSET_BUILD_DONE',flush=True)
