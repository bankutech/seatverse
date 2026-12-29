const fs=require('node:fs')
const validator=require('../.validation/node_modules/gltf-validator')
async function validate(){
 const files=JSON.parse(fs.readFileSync('glb/manifest.json')).map(x=>'glb/'+x.file)
 const web='../frontend/public/models/'
 files.push(...fs.readdirSync(web).filter(x=>x.endsWith('.glb')).map(x=>web+x))
 const report=[]
 for(const file of files){
  const {issues}=await validator.validateBytes(new Uint8Array(fs.readFileSync(file)),{uri:file,maxIssues:10000})
  const info={file,errors:issues.numErrors,warnings:issues.numWarnings,codes:[...new Set(issues.messages.filter(x=>x.severity<2).map(x=>x.code))]}
  report.push(info)
  if(info.errors)console.log(file,info.codes)
 }
 fs.writeFileSync('glb/validation.json',JSON.stringify(report,null,2))
 console.log(report.length,report.reduce((n,f)=>n+f.errors,0),'errors',report.reduce((n,f)=>n+f.warnings,0),'warnings')
}
validate()
