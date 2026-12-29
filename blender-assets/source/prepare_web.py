"""Validate the self-contained GLBs, convert visibility keys and build seat-only runtime bundles."""
import json
import struct
import math
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
ROOT = BASE/'glb'
WEB = BASE.parent/'frontend'/'public'/'models'
WEB.mkdir(parents=True, exist_ok=True)


def read(file):
    data = file.read_bytes()
    magic, version, size, length, typ = struct.unpack_from('<4sIII4s',data)
    assert (magic,version,size,typ)==(b'glTF',2,len(data),b'JSON')
    doc=json.loads(data[20:20+length])
    n, kind=struct.unpack_from('<I4s',data,20+length)
    assert kind==b'BIN\0' and n+28+length==size
    return doc,bytearray(data[28+length:][:doc['buffers'][0]['byteLength']])


def pad(data, char=b'\0'):
    return data+char*(-len(data)%4)


def write(file,doc,data):
    doc['buffers']=[dict(byteLength=len(data))]
    head=pad(json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode(),b' ')
    data=pad(data)
    file.write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(head)+len(data),len(head),b'JSON')
                     +head+struct.pack('<I4s',len(data),b'BIN\0')+data)


def animate(doc,data):
    if doc.get('animations'):return
    order=['STANDARD','IMAX','DOLBY','SCREENX','PLF','RECLINER','4DX','BOUTIQUE']
    def accessor(values,kind):
        data.extend(b'\0'*(-len(data)%4))
        view=len(doc['bufferViews'])
        doc['bufferViews'].append(dict(buffer=0,byteOffset=len(data),byteLength=4*len(values)))
        data.extend(struct.pack('<'+'f'*len(values),*values))
        entry=dict(bufferView=view,componentType=5126,type=kind,count=9)
        if kind=='SCALAR':entry.update(min=[0],max=[20])
        doc['accessors'].append(entry)
        return len(doc['accessors'])-1
    clock=accessor([i*2.5 for i in range(9)],'SCALAR')
    animation=dict(name='SeatVerse format reel',samplers=[],channels=[])
    for key,label in enumerate(order):
        index=next(i for i,n in enumerate(doc['nodes']) if n['name']=='SV_FORMAT_'+label)
        doc['nodes'][index]['scale']=[int(key==0)]*3
        scales=[int(i%8==key) for i in range(9) for axis in range(3)]
        out=accessor(scales,'VEC3')
        animation['samplers'].append(dict(input=clock,output=out,interpolation='STEP'))
        animation['channels'].append(dict(sampler=key,target=dict(node=index,path='scale')))
    doc['animations']=[animation]


def runtime(file,doc,data):
    # Keep unmodified geometry, UVs and per-part names. The app provides
    # dynamic materials, avoiding repeated texture downloads for every tier.
    for field in ['images','textures','samplers','materials','extensionsUsed','extensionsRequired']:
        doc.pop(field,None)
    for mesh in doc['meshes']:
        for p in mesh['primitives']:
            p.pop('material',None)
    views=[]
    binary=bytearray()
    remap={}
    for acc in doc['accessors']:
        old=acc['bufferView']
        if old not in remap:
            v=doc['bufferViews'][old].copy()
            offset=v.get('byteOffset',0)
            v['byteOffset']=len(binary)
            binary.extend(pad(data[offset:offset+v['byteLength']]))
            remap[old]=len(views)
            views.append(v)
        acc['bufferView']=remap[old]
    doc['bufferViews']=views
    write(WEB/file.name,doc,binary)


def repair_tangents(doc,data):
    """Recover only missing/degenerate UV tangents using the longest valid local basis."""
    changed=False
    def unpack(i, index, fmt):
        a=doc['accessors'][i]
        view=doc['bufferViews'][a['bufferView']]
        start=view.get('byteOffset',0)+a.get('byteOffset',0)+view.get('byteStride',struct.calcsize(fmt))*index
        return struct.unpack_from(fmt,data,start),start
    for mesh in doc['meshes']:
        for p in mesh['primitives']:
            attr=p['attributes']
            if 'NORMAL' not in attr:continue
            hasmap='normalTexture' in doc['materials'][p['material']]
            if 'TANGENT' not in attr and not hasmap:continue
            if 'TANGENT' in attr and 'lobby' not in file.name and 'fixture_asset' not in file.name:continue
            count=doc['accessors'][attr['NORMAL']]['count']
            tangents=[]
            missing='TANGENT' not in attr
            if missing:
                uv=[unpack(attr['TEXCOORD_0'],i,'<2f')[0] for i in range(count)]
                pos=[unpack(attr['POSITION'],i,'<3f')[0] for i in range(count)]
                ind=doc['accessors'][p['indices']]
                fmt={5121:'<B',5123:'<H',5125:'<I'}[ind['componentType']]
                tan=[[0.,0.,0.] for _ in pos]
                bit=[[0.,0.,0.] for _ in pos]
                for index in range(0,ind['count'],3):
                    a,b,c=[unpack(p['indices'],index+k,fmt)[0][0] for k in range(3)]
                    u,v=uv[b][0]-uv[a][0],uv[b][1]-uv[a][1]
                    r,s=uv[c][0]-uv[a][0],uv[c][1]-uv[a][1]
                    det=u*s-r*v
                    if abs(det)<1e-12:continue
                    for k in range(3):
                        x,y=pos[b][k]-pos[a][k],pos[c][k]-pos[a][k]
                        for j in (a,b,c):
                            tan[j][k]+=(s*x-v*y)/det
                            bit[j][k]+=(u*y-r*x)/det
            for i in range(count):
                if not missing:
                    t,off=unpack(attr['TANGENT'],i,'<4f')
                    if math.hypot(*t[:3])>.99:continue
                nx,ny,nz=unpack(attr['NORMAL'],i,'<3f')[0]
                x,y,z=tan[i] if missing else (0,0,0)
                d=nx*x+ny*y+nz*z
                x,y,z=x-d*nx,y-d*ny,z-d*nz
                if math.hypot(x,y,z)<1e-9:
                    x,y,z=(-ny,nx,0) if abs(nz)<.9 else (nz,0,-nx)
                length=math.hypot(x,y,z)
                sign=1
                if missing:
                    bx,by,bz=bit[i]
                    if (ny*z-nz*y)*bx+(nz*x-nx*z)*by+(nx*y-ny*x)*bz<0:sign=-1
                value=(x/length,y/length,z/length,sign)
                if missing:tangents.extend(value)
                else:struct.pack_into('<4f',data,off,*value)
                changed=True
            if missing:
                data.extend(b'\0'*(-len(data)%4))
                attr['TANGENT']=len(doc['accessors'])
                doc['accessors'].append(dict(bufferView=len(doc['bufferViews']),componentType=5126,type='VEC4',count=count))
                doc['bufferViews'].append(dict(buffer=0,byteOffset=len(data),byteLength=count*16,target=34962))
                data.extend(struct.pack('<'+'f'*len(tangents),*tangents))
    return changed


references={r['key']:r for r in json.loads((BASE/'source'/'reference_layouts.json').read_text('utf8'))}
results=[]
for file in ROOT.rglob('*.glb'):
    doc,data=read(file)
    if repair_tangents(doc,data):
        write(file,doc,data)
    if 'Switch_DEMO' in file.name:
        if not doc.get('animations'):
            animate(doc,data)
            write(file,doc,data)
            doc,data=read(file)
        assert len(doc['animations'][0]['channels'])==8
    assert not any('uri' in obj for obj in doc.get('images',[])+doc['buffers'])
    assert all(view.get('byteOffset',0)+view['byteLength']<=len(data) for view in doc['bufferViews'])
    assert len(doc['meshes']) and not any('PREVIEW_ONLY' in n.get('name','') for n in doc['nodes'])
    anchors={n['extras']['seat_code']:n for n in doc['nodes'] if 'model_kind' in n.get('extras',{})}
    error=0
    if file.parent.name=='auditoriums' or 'Switch_DEMO' in file.name:
        key=file.stem.split('_')[0] if file.parent.name=='auditoriums' else 'standard'
        seats=references[key]['seats']
        assert len(anchors)==len(seats),(file,len(anchors),len(seats))
        for s in seats:
            n=anchors[s['code']]
            error=max(error,math.dist([s['x'],s['y'],s['z']],n.get('translation',[0]*3)))
            rot=n.get('rotation',[0,0,0,1])
            assert abs(math.cos(2*math.atan2(rot[1],rot[3])-s['rot_y'])-1)<1e-7
            assert abs(n.get('scale',[1])[0]-s['render_width'])<.0001
            assert n.get('children')
        assert error<.001
    else:assert not anchors
    results.append(dict(file=file.relative_to(ROOT).as_posix(),bytes=file.stat().st_size,
                        meshes=len(doc['meshes']),seatAnchors=len(anchors),maxErrorMetres=error,
                        cameras=len(doc.get('cameras',[])),animations=len(doc.get('animations',[]))))
    if file.parent.name=='seats':runtime(file,doc,data)
assert len(results)==46,len(results)
(ROOT/'manifest.json').write_text(json.dumps(results,indent=2),encoding='utf8')
print('Verified',len(results),'GLBs. Largest anchor deviation (metres)', max(r['maxErrorMetres'] for r in results))
