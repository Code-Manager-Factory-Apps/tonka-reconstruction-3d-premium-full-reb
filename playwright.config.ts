import { defineConfig, devices } from '@playwright/test';
const isCI = Boolean((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CI);
export default defineConfig({testDir:'./tests/e2e',fullyParallel:true,forbidOnly:isCI,retries:isCI?1:0,reporter:'list',use:{baseURL:'http://127.0.0.1:4173',trace:'retain-on-failure'},projects:[{name:'chromium',use:{...devices['Desktop Chrome']}}],webServer:{command:'npm run dev -- --port 4173 --strictPort',url:'http://127.0.0.1:4173',reuseExistingServer:!isCI,timeout:30000}});
