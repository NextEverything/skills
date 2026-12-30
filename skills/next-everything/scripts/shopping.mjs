import {homedir} from 'node:os'
import {join,isAbsolute} from 'node:path'
import {randomUUID} from 'node:crypto'
import {lstatSync,openSync,closeSync,constants,readFileSync,writeFileSync,fstatSync,mkdirSync,renameSync,unlinkSync,rmdirSync,realpathSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {preferences} from './preferences.mjs'
const check=(ok,message='INVALID_PROFILE')=>{if(!ok)throw Error(message)}
function location(create=false){
  const dir=process.env.WORKSHOP_HOME??join(homedir(),'.next-workshop')
  check(isAbsolute(dir)&&typeof process.getuid==='function','PRIVATE_DIRECTORY_REQUIRED')
  if(create)mkdirSync(dir,{recursive:true,mode:0o700})
  const st=lstatSync(dir,{throwIfNoEntry:false})
  if(!st)return null
  check(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700,'PRIVATE_DIRECTORY_REQUIRED')
  return join(dir,'shopping.json')
}
function readJSON(file,privateFile){
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try{
    const st=fstatSync(fd)
    check(st.isFile()&&st.size<=8192)
    if(privateFile)check(st.nlink===1&&st.uid===process.getuid()&&(st.mode&0o777)===0o600,'PRIVATE_FILE_REQUIRED')
    return JSON.parse(readFileSync(fd,'utf8'))
  }finally{closeSync(fd)}
}
export function readShopping(){
  const file=location()
  if(!file||!lstatSync(file,{throwIfNoEntry:false}))return {configured:false,revision:'new',localOnly:true}
  const doc=readJSON(file,true)
  check(doc&&typeof doc.revision==='string'&&/^[a-f0-9-]{36}$/.test(doc.revision)&&Object.keys(doc).length===2)
  const profile=preferences(doc.profile)
  check(Object.keys(profile).length)
  return {configured:true,revision:doc.revision,localOnly:true,profile}
}
export function changeShopping(value,expectedRevision){
  const profile=value===null?null:preferences(value)
  if(profile)check(Object.keys(profile).length,'EMPTY_PROFILE')
  check(typeof expectedRevision==='string','REVISION_REQUIRED')
  const file=location(true),lock=file+'.lock',temp=file+'.'+randomUUID()
  try{mkdirSync(lock,{mode:0o700})}catch{throw Error('PROFILE_BUSY')}
  try{
    const current=readShopping()
    check(expectedRevision===current.revision,'STALE_PROFILE')
    if(!profile){
      if(current.configured)unlinkSync(file)
    }else{
      const data=JSON.stringify({revision:randomUUID(),profile})+'\n'
      writeFileSync(temp,data,{mode:0o600,flag:'wx'})
      try{renameSync(temp,file)}finally{if(lstatSync(temp,{throwIfNoEntry:false}))unlinkSync(temp)}
    }
    return readShopping()
  }finally{rmdirSync(lock)}
}
export function shoppingCLI(args){
  const [action='show',path,revision]=args
  if(action==='--help'){
    console.log('shopping show | example | save FILE.json [REVISION] | clear REVISION > local profile only. Use - for stdin. Existing profiles require the revision from show.')
    return
  }
  let result
  if(action==='show'&&args.length<=1)result=readShopping()
  else if(action==='example'&&args.length===1)result={destination:'PL',memberships:{allegroSmart:false,amazonPrime:false},preferredSellers:['kamami'],deliveryMethods:['locker','courier'],maxDeliveryDays:5}
  else if(action==='save'&&[2,3].includes(args.length)){
    const value=path==='-'?JSON.parse(readFileSync(0,'utf8')):readJSON(path,false)
    check(value!==null)
    result=changeShopping(value,revision??'new')
  }else if(action==='clear'&&args.length===2)result=changeShopping(null,path)
  else throw Error('USAGE')
  console.log(JSON.stringify(result))
}
export function shoppingError(e){
  const code=['PRIVATE_DIRECTORY_REQUIRED','PRIVATE_FILE_REQUIRED','PROFILE_BUSY','INVALID_PREFERENCES','STALE_PROFILE','EMPTY_PROFILE','USAGE'].includes(e?.message)?e.message:'INVALID_PROFILE'
  console.error(JSON.stringify({code,localOnly:true,guidance:'Check shopping show and the profile format. Do not retry stale updates automatically.'}))
  process.exitCode=2
}
if(process.argv[1]&&pathToFileURL(realpathSync(process.argv[1])).href===import.meta.url){
  try{shoppingCLI(process.argv.slice(2))}catch(e){shoppingError(e)}
}
