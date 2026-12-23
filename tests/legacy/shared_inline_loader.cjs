'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Load the exact browser utility into each standalone source VM. Old --src
// baselines have no shared file and keep their original standalone contract.
function loadSharedInline(src,context){
 const modular=fs.existsSync(path.resolve(src,'../markdown/inline/legacy.mts'));
 const file=path.resolve(src,modular?'../../target/renderer/inline-scanner.js':'../shared/inline-scanner.js');
 if(!modular&&!fs.existsSync(file))return null;
 vm.runInContext(fs.readFileSync(file,'utf8'),context,{filename:'shared/inline-scanner.js',timeout:2000});
 if(!context.window)context.window={};
 context.window.EKInlineSyntax=context.EKInlineSyntax;
 const paragraph=path.resolve(src,'../shared/paragraph-view.js');
 if(fs.existsSync(paragraph)){
  vm.runInContext(fs.readFileSync(paragraph,'utf8'),context,{filename:'shared/paragraph-view.js',timeout:2000});
  context.window.EKParagraphView=context.EKParagraphView;
 }
 return context.EKInlineSyntax;
}
module.exports={loadSharedInline};
