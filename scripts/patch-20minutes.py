"""Repair the pinned 20 Minutes Till Dawn Unity build (maintenance only).

Input: original concatenated 20minutes.data.part1 + part2 from upstream commit
e82366ecffd3ed46f804da050d02a44422986204. Docker uses the published repair
archive directly; these optional Python packages are not runtime dependencies.
"""
import argparse
import csv
import hashlib
import io
from pathlib import Path
import re
import struct
import tempfile

import UnityPy
import freetype
import numpy as np
from scipy.ndimage import distance_transform_edt

ROOT=Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('input',type=Path,help='Original concatenated Unity data file')
parser.add_argument('--output',type=Path,default=ROOT/'games/20-minutes/Build')
args=parser.parse_args()
original=args.input.read_bytes()
if hashlib.sha256(original).hexdigest()!='aadb61a72cadf75323953a0ce30490bcb107db5bab2e7bd999dabde22b6c49c0':
    parser.error('Input is not the pinned original Unity data file; refusing to patch')
work=tempfile.TemporaryDirectory(prefix='nas-20minutes-fonts-')
position=original.index(0)+1
header=struct.unpack_from('<I',original,position)[0];position+=4
entries={}
while position<header:
    offset,size,length=struct.unpack_from('<III',original,position);position+=12
    name=original[position:position+length].decode();position+=length
    entries[name]=original[offset:offset+size]
env=UnityPy.load(entries['data.unity3d'])

def read_string(raw,p):
    length=struct.unpack_from('<I',raw,p)[0]
    return raw[p+4:p+4+length].decode(),(p+4+length+3)&~3
def write_string(value):
    b=value.encode();return struct.pack('<I',len(b))+b+b'\0'*((-len(b))%4)
def classname(obj):
    if obj.type.name!='MonoBehaviour':return None
    r=obj.get_raw_data()
    return struct.unpack_from('<q',r,20)[0] if len(r)>=28 else None

objects={(o.assets_file.name,o.path_id):o for o in env.objects}
loc=next(o for o in env.objects if o.type.name=='TextAsset' and o.read().m_Name=='localization')
locdata=loc.read()
rows=list(csv.DictReader(io.StringIO(locdata.m_Script)))
keys={r['key']:r for r in rows}
for row in rows:
    if row['key']=='menu_languages':row['ch']='语言：简体中文'
    if row['key']=='menu_quit':row['ch']='网页版移植'

# Some upgrades have no description row and fall back to an English name
# synthesized at runtime. Add Chinese fallback text without changing effects.
supplement={
    'summon_damage_label':'召唤物伤害',
}
for key,value in supplement.items():
    if key in keys:continue
    row={column:'' for column in rows[0]};row.update(key=key,en=value,ch=value,tc=value)
    rows.append(row);keys[key]=row

for row in list(rows):
    if not row['key'].endswith('_name'):continue
    key=row['key'][:-5]+'_description'
    if key in keys or key+'_2' in keys:continue
    value='强化「'+row['ch']+'」，在本局生效。'
    description={column:'' for column in rows[0]}
    description.update(key=key,en='Improves '+row['en']+' for this run.',ch=value,tc=value)
    rows.append(description);keys[key]=description

extra={
    'Revolver':keys['revolver_name']['ch'],
    'A trusty, balanced weapon.':keys['revolver_description']['ch'],
    'Character name':'角色','Character skill description goes here.':'',
    'Unlocked!':'已解锁！','Unlocks':'解锁项目',
    'Language: English\n':'语言：简体中文\n',
    'Press and Hold to purchase runes.':'长按购买符文。',
    'Shield':'护盾','Skill Title':'技能','Skill Description here':'',
    'Skill description goes here.':'','Description Here\n':'',
    'Powerup Name':'升级','Name Here':'名称','Name':'名称',
    'Power':'力量','Rank':'等级','Rank 1+':'等级 1+','Rank 5+':'等级 5+',
    'Rank 10+':'等级 10+','Rank 15+':'等级 15+',
    'Left Stick':'左摇杆','Right Stick':'右摇杆','Right Trigger':'右扳机',
    'LM (Hold)-射击':'鼠标左键（按住）-射击','Space(Toggle)-自动射击':'空格（切换）-自动射击',
    'Temple unlock condition':'通关黑暗森林后解锁',
    'Pumpkin unlock condition':'通关神庙遗址后解锁',
}
for row in rows:
    # Localized components overwrite their placeholders at runtime; this also
    # covers the few scene labels that have no localizer attached in this port.
    if row.get('en') and row.get('ch') and row['en'] not in extra:
        extra[row['en']]=row['ch']
    if row.get('en') and row.get('ch'):
        extra.setdefault(row['en']+'\n',row['ch']+'\n')

runtime_translations={
    'Unlock<br>':'解锁<br>','Unlocked ':'已解锁 ',
    'Adds a companion or summoned weapon that follows you and fights nearby enemies.':'增加跟随你的伙伴或召唤武器，攻击附近的敌人。',
    'Adds holy power, shields, or smite effects.':'增强神圣力量、护盾或惩击效果。',
    'Adds or improves burn damage against enemies.':'增加或增强对敌人的燃烧伤害。',
    'Adds or improves freeze effects against enemies.':'增加或增强对敌人的冰冻效果。',
    'Adds or improves lightning attacks against enemies.':'增加或增强对敌人的闪电攻击。',
    'Adds or improves shadow and curse effects.':'增加或增强暗影与诅咒效果。',
    'Improves ':'强化 ', ' for this run.':'，在本局生效。',
    'Improves movement speed or rewards staying mobile.':'提升移动速度，或在移动时获得增益。',
    'Improves reloads, ammo, or weapon uptime.':'改善换弹、弹药或武器持续攻击能力。',
    'Improves survivability and health recovery.':'提升生存能力与生命恢复。',
    'Improves your shots and bullet damage.':'强化射击与子弹伤害。',
    'Reload faster and keep your weapon ready between fights.':'加快换弹，让武器随时准备战斗。',
    'Summon a deer companion that follows you and helps fight enemies.':'召唤跟随你的鹿伙伴，协助攻击敌人。',
    'Summon a dragon companion that follows you and fights for you.':'召唤跟随你的龙伙伴，为你战斗。',
    'Summon a ghost companion that follows you and attacks nearby enemies.':'召唤跟随你的幽灵伙伴，攻击附近的敌人。',
    'Summon a magic lens that follows you and empowers shots that pass through it.':'召唤跟随你的魔法透镜，强化穿过透镜的子弹。',
    'Summon a magic scythe that orbits you and cuts nearby enemies.':'召唤围绕你的魔法镰刀，斩击附近的敌人。',
    'Summon a shadow bat companion that follows you and attacks enemies.':'召唤跟随你的暗影蝙蝠，攻击敌人。',
    'Summon an electric bug companion that follows you and shocks enemies.':'召唤跟随你的电虫，以电击攻击敌人。',
    'Summon magic spears that follow you and protect you.':'召唤跟随你的魔法长枪，保护你。',
}

# Bake the entire Chinese translation to one atlas; this port cannot reliably
# grow the dynamic TMP atlas after the few glyphs included by the upstream.
fontobj=objects['sharedassets0.assets',3458]
r=fontobj.get_raw_data();name,p=read_string(r,28);p+=20
_,p=read_string(r,p);_,p=read_string(r,p);p+=12;modepos=p;p+=8
_,p=read_string(r,p);_,p=read_string(r,p);point=struct.unpack_from('<I',r,p)[0];p+=68
glyphpos=p;ng=struct.unpack_from('<I',r,p)[0];p+=4+ng*48
nc=struct.unpack_from('<I',r,p)[0];p+=4+nc*16
texpos=p;nt=struct.unpack_from('<I',r,p)[0];p+=4+nt*12+12
used=struct.unpack_from('<I',r,p)[0];p+=4+used*16
free=struct.unpack_from('<I',r,p)[0];p+=4+free*16
legacy,p2=read_string(r,p)
assert not legacy
tail=r[texpos:]
print('Font tables:',ng,nc,'mode',struct.unpack_from('<I',r,modepos)[0],flush=True)

font=objects['sharedassets0.assets',420].read()
ttf=Path(work.name)/'NotoSansSC-Regular.ttf';ttf.write_bytes(bytes(font.m_FontData))
face=freetype.Face(str(ttf));face.set_pixel_sizes(0,point)
text=''.join(row[col] for row in rows for col in ['ch','tc'])+''.join(extra.values())+''.join(runtime_translations.values())+'解锁已生命语言所有升级重新开始'+''.join(chr(i) for i in range(32,256))
codepoints=sorted({ord(c) for c in text if ord(c)>=32 and face.get_char_index(ord(c))})
atlas=np.zeros((4096,4096),dtype=np.uint8)
glyphs=[];characters=[];seen={};pad=9;x=y=1;rowheight=0
for code in codepoints:
    index=face.get_char_index(code)
    if index not in seen:
        face.load_glyph(index,freetype.FT_LOAD_RENDER|freetype.FT_LOAD_TARGET_NORMAL)
        g=face.glyph;bm=g.bitmap;w,h=bm.width,bm.rows
        rw,rh=w+2*pad,h+2*pad
        if x+rw>=4096:x=1;y+=rowheight+1;rowheight=0
        if y+rh>=4096:raise RuntimeError('Font atlas overflow')
        if w and h:
            alpha=np.array(bm.buffer,dtype=np.uint8).reshape(h,abs(bm.pitch))[:,:w]
            mask=np.pad(alpha>127,pad)
            distance=distance_transform_edt(mask)-distance_transform_edt(~mask)
            sdf=np.clip(128+distance*(127/pad),0,255).astype(np.uint8)
            # Unity texture storage starts at the bottom-left.
            atlas[y:y+rh,x:x+rw]=np.flipud(sdf)
        metrics=g.metrics
        glyphs.append(struct.pack('<I5f4ifI',index,
            metrics.width/64,metrics.height/64,metrics.horiBearingX/64,
            metrics.horiBearingY/64,metrics.horiAdvance/64,x+pad,y+pad,w,h,1.0,0))
        seen[index]=True;x+=rw+1;rowheight=max(rowheight,rh)
    characters.append(struct.pack('<IIIf',1,code,index,1.0))
prefix=bytearray(r[:glyphpos]);struct.pack_into('<I',prefix,modepos,0)
new=bytes(prefix)+struct.pack('<I',len(glyphs))+b''.join(glyphs)+struct.pack('<I',len(characters))+b''.join(characters)+tail
# The TMP legacy fields contain atlas width, height, padding and render mode.
# Match the unique old width/height/padding sequence after the texture tables.
old=struct.pack('<IIII',1024,1024,9,4169)
positions=[i for i in range(len(new)) if new.startswith(old,i)]
if not positions:
    old=struct.pack('<III',1024,1024,9)
    positions=[i for i in range(len(new)) if new.startswith(old,i)]
assert len(positions)==1,positions
new=new[:positions[0]]+struct.pack('<II',4096,4096)+new[positions[0]+8:]
fontobj.set_raw_data(new)
tex=objects['sharedassets0.assets',63].read();tex.m_Width=4096;tex.m_Height=4096;tex.m_TextureFormat=4
rgba=np.full((4096,4096,4),255,dtype=np.uint8);rgba[:,:,3]=atlas
tex.m_CompleteImageSize=rgba.size;tex.m_MipCount=1;tex.image_data=rgba.tobytes();tex.save()
material=objects['sharedassets0.assets',15].read()
material.m_SavedProperties.m_Floats=[(k,4096.0 if k in ['_TextureWidth','_TextureHeight'] else v) for k,v in material.m_SavedProperties.m_Floats]
material.save()
for fontid in [3387,3432]:
    o=objects['sharedassets0.assets',fontid];raw=bytearray(o.get_raw_data())
    start=raw.index(struct.pack('<iq',0,3458))-12
    assert struct.unpack_from('<iq',raw,start)==(0,3456)
    raw[start:start+24]=struct.pack('<iqiq',0,3458,0,3456)
    o.set_raw_data(bytes(raw))
print('Baked Chinese font:',len(characters),'characters,',len(glyphs),'glyphs',flush=True)

# Restore the serialized upgrade references that were blanked by the port.
norm=lambda s:re.sub('[^a-z0-9]','',s.lower())
basekeys={norm(k[:-5]):k[:-5] for k in keys if k.endswith('_name')}
aliases={'QuickLearneer':'shana_perk_quick_learner','Seige':'siege','IntenseFlame':'intense_burn',
         'IceShard':'ice_shards','ShanasHalo':'shana_perk_halo','SoulPowered':'soul_power',
         'Frenzy_0':'hastur_perk_frenzy','AgedDragon':'trained_dragon',
         'ReaperRounds':'death_rounds','SummonMastery':'summon_damage_label',
         'TomeOfPower':'tome_of_power','TomeOfRage':'tome_of_rage','TomeOfSummoning':'tome_of_summoning'}
icons={}
for o in env.objects:
    if o.type.name=='Sprite':
        n=o.read().m_Name
        if n.startswith('Icon_'):icons.setdefault(norm(n[5:]),o)
icon_alias={'Frenzy_0':'Frenz','HiddenBlade':'Hidden_Bladee','QuickLearneer':'QuickLearner',
    'StrongWill':'Iron_Will','ThousandBlades':'ThousandSwords','ArmedAndReady':'FreshClip',
    'BestFriends':'EnergeticFriend','ElectroMage':'ElectroMagic','FrostMage':'IceMagic',
    'Frostbite':'FrostBit','IntenseFlame':'IntenseBurn','LightBullets':'LightBullet',
    'Penetration':'Penetrator','PyroMage':'FireMagic','Seige':'Siege',
    'ShadowBlade':'ShadowScythe','SoulExpand':'SoulConversion','SplitFire':'SplitShot',
    'Thunderspawns':'Electrospawns'}
missing=[];patched=0
for o in env.objects:
    if classname(o)!=652:continue
    r=o.get_raw_data();n,p=read_string(r,28)
    b=aliases.get(n)
    if not b:
        simple=re.sub(r'_\d+$','',n)
        b=basekeys.get(norm(simple))
        if not b:
            matches=[k[:-5] for k in keys if k.endswith('_name') and norm(k[:-5]).endswith(norm(simple))]
            if len(matches)==1:b=matches[0]
    if b and b.endswith('_label'):
        namekey=b;deskey='summon_damage_label'
    elif b:
        namekey=b+'_name';deskey=b+'_description'
        if namekey not in keys and b in keys:namekey=b
        if deskey not in keys and deskey+'_2' in keys:deskey+='_2'
    else:
        missing.append(n);continue
    if namekey not in keys:
        missing.append((n,namekey,deskey));continue
    # Several upgrades describe their numeric changes at runtime. Leave that
    # path intact when the original translation table has no description key.
    if deskey not in keys:deskey=''
    icon=icons.get(norm(icon_alias.get(n,n))) or icons.get(norm(n.replace('TomeOf','Tome')))
    if not icon:
        missing.append(('icon',n));continue
    dest=o.assets_file
    target=icon.assets_file.name
    if target==dest.name:fileid=0
    else:
        found=[i+1 for i,f in enumerate(dest.externals) if Path(f.path).name==target]
        if found:fileid=found[0]
        else:
            from UnityPy.files.SerializedFile import FileIdentifier
            f=FileIdentifier.__new__(FileIdentifier);f.path=target;f.guid=b'\0'*16;f.type=0;f.temp_empty=''
            dest.externals.append(f);fileid=len(dest.externals)
    _,rest=read_string(r,p+12);_,rest=read_string(r,rest)
    o.set_raw_data(r[:p]+struct.pack('<iq',fileid,icon.path_id)+write_string(namekey)+write_string(deskey)+r[rest:])
    patched+=1
print('Restored upgrade references:',patched,'unmapped:',missing,flush=True)

# Replace untranslated labels that are serialized directly into scenes.
changed=0
for o in env.objects:
    if classname(o)!=1192:continue
    r=o.get_raw_data()
    try:t,p=read_string(r,88)
    except Exception:continue
    value=extra.get(t)
    if t.startswith('Unlock\n'):value=t.replace('Unlock','解锁',1)
    if t.startswith('Unlocked '):value=t.replace('Unlocked ','已解锁 ',1)
    if value is not None and value!=t:
        r=r[:88]+write_string(value)+r[p:];changed+=1
        _,p=read_string(r,88)
    if p+68<=len(r):
        red,green,blue,alpha=struct.unpack_from('<4f',r,p+52)
        if 0<=red<0.5 and red<green<0.6 and 0<=blue<green:
            q=bytearray(r)
            struct.pack_into('<4B',q,p+48,179,199,173,round(alpha*255))
            struct.pack_into('<4f',q,p+52,0.70,0.78,0.68,alpha);r=bytes(q)
    # Express body labels were designed for tiny Latin pixel glyphs. Chinese
    # needs enough pixels for its strokes; keep headings and numeric HUD sizes.
    if p+216<=len(r):
        fs,base=struct.unpack_from('<2f',r,p+192)
        if 0<fs<12 and 0<base<12:
            q=bytearray(r);struct.pack_into('<2f',q,p+192,12.0,12.0);r=bytes(q)
    o.set_raw_data(r)
print('Translated scene labels:',changed,flush=True)

# The upgrade-title boxes are only 16 units tall; the CJK fallback line is taller
# than the Latin pixel font and gets fully clipped by the original overflow mode.
for rectid in [1059,1080]:
    rect=objects['level1',rectid].read()
    rect.m_SizeDelta.y=32.0
    rect.save()

s=io.StringIO(newline='');writer=csv.DictWriter(s,fieldnames=list(rows[0]),quoting=csv.QUOTE_ALL,lineterminator='\r\n');writer.writeheader();writer.writerows(rows)
locdata.m_Script=s.getvalue();locdata.save()

# Translate hard-coded runtime messages in the IL2CPP string table.
metadata=bytearray(entries['Il2CppData/Metadata/global-metadata.dat'])
litoff,litsize,dataoff,datasize=struct.unpack_from('<IIII',metadata,8)
translations=runtime_translations
append=bytearray();count=0
for pos in range(litoff,litoff+litsize,8):
    length,index=struct.unpack_from('<II',metadata,pos)
    t=bytes(metadata[dataoff+index:dataoff+index+length]).decode('utf-8','replace')
    if t in translations:
        b=translations[t].encode();struct.pack_into('<II',metadata,pos,len(b),datasize+len(append));append+=b;count+=1
if append:
    metadata[dataoff+datasize:dataoff+datasize]=append
    # Metadata header stores absolute offsets for subsequent sections.
    for pos in range(8,256,8):
        offset=struct.unpack_from('<I',metadata,pos)[0]
        if offset>=dataoff+datasize:struct.pack_into('<I',metadata,pos,offset+len(append))
    struct.pack_into('<I',metadata,20,datasize+len(append))
    entries['Il2CppData/Metadata/global-metadata.dat']=bytes(metadata)
print('Translated runtime labels:',count,flush=True)

bundle=next(iter(env.files.values()))
entries['data.unity3d']=bundle.save(packer='lz4')
names=list(entries)
magic=b'UnityWebData1.0\0';headsize=len(magic)+4+sum(12+len(n.encode()) for n in names)
headers=[magic,struct.pack('<I',headsize)];pos=headsize
for n in names:
    b=entries[n];name=n.encode();headers.append(struct.pack('<III',pos,len(b),len(name))+name);pos+=len(b)
data=b''.join(headers)+b''.join(entries.values())
build=args.output;build.mkdir(parents=True,exist_ok=True);split=20866662
(build/'20minutes.data.part1').write_bytes(data[:split]);(build/'20minutes.data.part2').write_bytes(data[split:])
print('Patched data bytes:',len(data),'upstream:',len(original),flush=True)

# The browser loader verifies these hashes and avoids the previous cached build.
manifest_path=ROOT/'src/20minutes-resources.json'
import json
manifest=json.loads(manifest_path.read_text(encoding='utf-8'))
for file in manifest['files']:
    path=build/Path(file['path']).name
    if path.exists():
        file['size']=path.stat().st_size
        file['sha256']=hashlib.sha256(path.read_bytes()).hexdigest()
manifest['version']='fonts-zh-'+hashlib.sha256(data).hexdigest()[:12]
manifest_path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
work.cleanup()
