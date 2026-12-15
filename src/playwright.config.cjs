const {defineConfig}=require('@playwright/test');
module.exports=defineConfig({testDir:'tests',testMatch:'*.spec.cjs',fullyParallel:false,workers:1,timeout:60000,reporter:[['list']],use:{baseURL:'http://127.0.0.1:8085',headless:true,viewport:{width:1440,height:1000},trace:'retain-on-failure',screenshot:'only-on-failure'}});
