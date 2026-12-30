'use strict';
const {root,revision:sha,valid}=require('../lesson-format');
const {isId}=require('../video-voice');
async function getLesson(id,revision){
  if(!isId(id)||!sha.test(revision))return;
  const pilot=require('../guides/pilot.json')[id];
  if(pilot?.revision===revision&&valid(pilot,id))return pilot;
  const result=await fetch(root+revision+'/cards/'+id+'.json',{redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!result.ok)return;
  const row=await result.json();
  if(valid(row,id))return {...row,revision};
}
module.exports={getLesson};
