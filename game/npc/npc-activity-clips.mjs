// Original, low-cost quaternion tracks for the existing Meshy Mixamo skeleton.
// Never replace source GLB bytes; caller supplies a dedicated preview rig.
export function buildNpcActivityClips(T,root,neutralPose,requestedNames=null){
 const bones=[];root.traverse(b=>{if(b.isBone)bones.push(b)});
 const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
 const find=s=>bones.find(b=>normalize(b.name)===normalize('mixamorig:'+s));
 const required=['LeftArm','RightArm','LeftForeArm','RightForeArm','LeftHand','RightHand','Spine'];
 if(!required.every(s=>find(s)))throw Error('NPC activity rig missing expected bones');
 const originals=bones.map(b=>b.quaternion.clone());
 const restore=qs=>{bones.forEach((b,i)=>b.quaternion.copy(qs[i]));root.updateWorldMatrix(true,true)};
 function turn(name,childName,xyz){
  const bone=find(name),child=find(childName);
  if(!bone||!child||child.parent!==bone)throw Error('Invalid NPC bone chain');
  root.updateWorldMatrix(true,true);
  const direction=child.getWorldPosition(new T.Vector3()).sub(bone.getWorldPosition(new T.Vector3()));
  if(direction.lengthSq()<1e-8)throw Error('Invalid NPC bone length');
  const delta=new T.Quaternion().setFromUnitVectors(direction.normalize(),new T.Vector3(...xyz).normalize());
  const q=bone.getWorldQuaternion(new T.Quaternion());
  bone.quaternion.copy(bone.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(delta.multiply(q)));
  root.updateWorldMatrix(true,true);
 }
 const result=[];
 try{
  if(neutralPose===undefined){
   // Reuse the same bone-chain turn primitive and neutral arm targets as
   // the authored Meshy rest pose. Original quaternions are restored below.
   for(const [side,sign] of [['Left',1],['Right',-1]]){
    turn(side+'Arm',side+'ForeArm',[sign*.38,-.93,0]);
    turn(side+'ForeArm',side+'Hand',[sign*.24,-.97,.05]);
   }
  }else if(typeof neutralPose!=='function'||neutralPose(root)!==true)throw Error('NPC neutral rig unavailable');
  const neutral=bones.map(b=>b.quaternion.clone());
  const specs=[
   ['NPC_Fish',3.2],['NPC_Farm',1.8],['NPC_Gather',1.8],['NPC_Rest',3],['NPC_Tread',1.6],['NPC_BankWalk',.8],['NPC_BankReel',.65],['NPC_BankSprint',.36]
  ];
  if(requestedNames!==null&&(!Array.isArray(requestedNames)||!requestedNames.length||
   requestedNames.some(name=>!specs.some(([id])=>id===name))))throw Error('Unknown activity clip selection');
  for(const [name,duration] of specs){
   if(requestedNames!==null&&!requestedNames.includes(name))continue;
   // Explicit private-preview opt-in; preserve existing default NPC clip catalog.
   if(['NPC_BankWalk','NPC_BankReel','NPC_BankSprint'].includes(name)&&requestedNames===null)continue;
   if(['NPC_BankWalk','NPC_BankSprint'].includes(name)&&!['LeftUpLeg','RightUpLeg','LeftLeg','RightLeg','LeftFoot','RightFoot'].every(s=>find(s)))throw Error('Bank walk leg rig unavailable');
   const frames=9,times=[],values=bones.map(()=>[]);
   for(let i=0;i<frames;i++){
    restore(neutral);
    const phase=2*Math.PI*i/(frames-1),wave=Math.sin(phase),swing=(1-Math.cos(phase))/2;
    if(name==='NPC_BankReel'){
     const lift=Math.sin(Math.PI*i/(frames-1));
     turn('RightArm','RightForeArm',[-.36,-.58+.65*lift,.65]);
     turn('RightForeArm','RightHand',[-.16,.15+.75*lift,.95-.45*lift]);
     turn('LeftArm','LeftForeArm',[.28,-.75+.3*lift,.45]);
     turn('LeftForeArm','LeftHand',[-.1,-.22+.4*lift,.95]);
     find('Spine').rotateX(-.12*lift);
    }else if(name==='NPC_BankSprint'){
     // Short in-place running flourish; never a root-motion displacement.
     for(const [side,sign] of [['Left',1],['Right',-1]]){
      const stride=sign*wave;
      turn(side+'UpLeg',side+'Leg',[sign*.09,-.82,stride*.75]);
      turn(side+'Leg',side+'Foot',[sign*.04,-.8,-.25-.5*Math.max(0,-stride)]);
      turn(side+'Arm',side+'ForeArm',[sign*.24,-.8,-stride*.7]);
      turn(side+'ForeArm',side+'Hand',[sign*.12,-.35,.8-stride*.2]);
     }
     find('Spine').rotateX(.16);
    }else if(name==='NPC_BankWalk'){
     // Opposite arm and leg swings; bone-only in-place motion, no root translation.
     for(const [side,sign] of [['Left',1],['Right',-1]]){
      const stride=sign*wave;
      turn(side+'UpLeg',side+'Leg',[sign*.08,-1,stride*.33]);
      turn(side+'Leg',side+'Foot',[sign*.04,-1,-.12-.22*Math.max(0,-stride)]);
      turn(side+'Arm',side+'ForeArm',[sign*.28,-1,-stride*.32]);
      turn(side+'ForeArm',side+'Hand',[sign*.18,-1,.1-stride*.2]);
     }
     find('Spine').rotateX(.045);
    }else if(name==='NPC_Fish'){
     turn('RightArm','RightForeArm',[-.36,-.58,.65+.27*wave]);
     turn('RightForeArm','RightHand',[-.16,-.05+.55*wave,.95]);
     turn('LeftArm','LeftForeArm',[.28,-.75,.45]);
     turn('LeftForeArm','LeftHand',[-.1,-.22,.95]);
    }else if(name==='NPC_Farm'||name==='NPC_Gather'){
     find('Spine').rotateX(.12+.22*swing);
     for(const [side,sign] of [['Left',1],['Right',-1]]){
      turn(side+'Arm',side+'ForeArm',[sign*.28,-.65+.28*wave,.67]);
      turn(side+'ForeArm',side+'Hand',[-sign*.12,-.6+.55*wave,.8]);
     }
    }else if(name==='NPC_Tread'){
     for(const [side,sign] of [['Left',1],['Right',-1]]){
      turn(side+'Arm',side+'ForeArm',[sign*(.65+.2*wave),-.35,.45]);
      turn(side+'ForeArm',side+'Hand',[sign*.45,-.2,.8+.15*wave]);
     }
    }else find('Spine').rotateX(.045+.025*wave);
    times.push(duration*i/(frames-1));
    bones.forEach((b,j)=>values[j].push(...b.quaternion.toArray()));
   }
   result.push(new T.AnimationClip(name,duration,bones.map((b,j)=>new T.QuaternionKeyframeTrack(b.name+'.quaternion',times,values[j]))));
  }
 }finally{restore(originals)}
 return result;
}
