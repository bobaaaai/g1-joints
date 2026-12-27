# The DeepMind walking model without its pictures, plus soft shapes so a falling body meets the floor.
import re
s=open('g1_mjx_feetonly.xml').read()
s=re.sub(r'<!--.*?-->','',s,flags=re.S)
s=re.sub(r'\s*<geom[^>]*class="visual"[^>]*/>','',s)
s=re.sub(r'\s*<(mesh|material|texture)\b[^>]*/>','',s)
s=re.sub(r'<asset>\s*</asset>','',s)
s=s.replace('size="0.09 0.03 0.008"','size="0.1 0.034 0.008"')
s=s.replace(' material="silver"','').replace('group="2" type="mesh"','group="2"')
extra={'pelvis':('<geom name="hips" type="capsule" size="0.07" fromto="0 -0.05 -0.07 0 0.05 -0.07"/>','hips'),
'torso_link':('<geom name="chest" type="capsule" size="0.085" fromto="0.005 0 0.06 0.005 0 0.24"/><geom name="head" type="sphere" size="0.085" pos="0.005 0 0.44"/><geom name="shoulders" type="capsule" size="0.05" fromto="0 -0.1 0.24 0 0.1 0.24"/>','chest head shoulders')}
for side in('left','right'):
    extra[side+'_elbow_link']=(f'<geom name="{side}_forearm" type="capsule" size="0.032" fromto="0 0 0 0.12 0 -0.01"/>',side+'_forearm')
    extra[side+'_shoulder_yaw_link']=(f'<geom name="{side}_upper" type="capsule" size="0.035" fromto="0 0 0.02 0.01 0 -0.07"/>',side+'_upper')
names=[]
for body,(g,n) in extra.items():
    assert f'<body name="{body}"' in s,body
    s=re.sub(r'(<body name="'+body+r'"[^>]*>)',lambda m:m.group(1)+g.replace('<geom ','<geom density="0" '),s,1); names+=n.split()
names+=['left_thigh','right_thigh','left_shin','right_shin','left_hand_collision','right_hand_collision']
pairs=''.join(f'<pair geom1="{n}" geom2="floor" condim="3" friction="0.7 0.7"/>' for n in names)
for a in('left','right'):
    pairs+=''.join(f'<pair geom1="{a}_{p}" geom2="{q}" condim="1"/>' for p in('hand_collision','forearm') for q in('chest','hips'))
s=s.replace('</contact>',pairs+'</contact>')
s=s.replace('<worldbody>','<worldbody><geom name="floor" type="plane" size="0 0 0.01"/>',1)
key=re.search(r'<keyframe>.*?</keyframe>',open('scene_mjx_feetonly_flat_terrain.xml').read(),re.S).group(0)
s=re.sub(r'\s*<keyframe>.*?</keyframe>','',s,flags=re.S).replace('</mujoco>',key+'</mujoco>')
N=3 # balls to throw
balls=''.join(f'<body name="ball{i}" pos="{8+i} 8 0.12"><freejoint name="ball{i}_free"/><geom name="ball{i}" type="sphere" size="0.11" mass="1.6"/></body>' for i in range(N))
s=s.replace('</worldbody>',balls+'</worldbody>')
hit=names+['left_foot','right_foot']
s=s.replace('</contact>',''.join(f'<pair geom1="ball{i}" geom2="{n}" condim="1" solref="0.01 0.6"/>' for i in range(N) for n in hit)+''.join(f'<pair geom1="ball{i}" geom2="floor" condim="4" friction="0.6 0.6 0.003" solref="0.012 0.35"/>' for i in range(N))+'</contact>')
tail=' '.join(f'{8+i} 8 0.12 1 0 0 0' for i in range(N))
s=re.sub(r'(<key name="[a-z_]+"\s+qpos="[^"]*?)\s*"',lambda m:m.group(1)+' '+tail+'"',s)
s=re.sub(r'\n\s*\n+','\n',s)
open('g1-physics.xml','w').write(s); print(len(s))
