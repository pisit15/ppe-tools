const { defineConfig } = require('@playwright/test');
module.exports=defineConfig({
  testDir:'./tests',testMatch:'ohse.spec.cjs',workers:1,timeout:90000,expect:{timeout:15000},
  webServer:[
    {command:'node tests/ohse-fixture.cjs',url:'http://127.0.0.1:4336/health',timeout:60000,env:{PORT:'4336',OHSE_ROWS:''}},
    {command:'node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port 4335',url:'http://127.0.0.1:4335/ohse',timeout:180000,
      env:{NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:4336',NEXT_PUBLIC_SUPABASE_ANON_KEY:'local-ohse-anon',SUPABASE_SERVICE_ROLE_KEY:'local-ohse-service',TOOLS_SESSION_SECRET:'local-ohse-session-secret',NEXT_TELEMETRY_DISABLED:'1'}}
  ],
  use:{baseURL:'http://127.0.0.1:4335',channel:'chrome',headless:true,viewport:{width:1536,height:730},screenshot:'only-on-failure',trace:'retain-on-failure'},reporter:[['list']],
});
