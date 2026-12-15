const playwright=require('@playwright/test');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const test=playwright.test.extend({
 isolatedRequestLimits:[async({},use)=>{
  const args=process.env.MEDELIFE_TEST_PHP_INI?['-c',process.env.MEDELIFE_TEST_PHP_INI]:[];
  execFileSync(process.env.MEDELIFE_TEST_PHP||'php',[...args,path.join(__dirname,'reset-limits.php')],{stdio:'pipe'});
  await use();
 },{auto:true}],
});
module.exports={...playwright,test};
