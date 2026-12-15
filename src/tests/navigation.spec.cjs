const {test,expect}=require('./fixtures.cjs');
async function login(page,user){await page.goto('/login');await page.locator('#loginEmail').fill(user+'@example.test');await page.locator('#loginPassword').fill('Test-only-pass-2026!');await page.locator('#btnSignIn').click();await page.waitForURL(/dashboard/);}
test('pharmacy uses the Community and every legacy logout revokes the server session',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await login(page,'pharmacy_a');await page.getByText('Search Patient',{exact:true}).click();await expect(page.locator('#sInput')).toHaveCount(0);await page.locator('#rxCodeInput').fill('RX000000');await page.getByRole('button',{name:'Search',exact:true}).click();await expect(page.locator('#searchResults')).toContainText('No patient-authorized prescription share matched');await page.locator('#dashboardModal .close-modal').click();
 await page.locator('.dashboard-tabs').getByText('Community',{exact:true}).click();await expect(page).toHaveURL(/\/community$/);await expect(page.locator('article.post').first()).toBeVisible();
 await page.goto('/pharmacy-dashboard');await page.getByRole('button',{name:'Logout',exact:true}).click();await page.waitForURL(/index/);expect((await page.request.get('/api/check_session.php')).status()).toBe(401);
 await login(page,'patient_a');await page.goto('/profile');await page.getByText('Account',{exact:true}).click();await page.getByRole('button',{name:'Log Out',exact:true}).click();await page.waitForURL(/index/);expect((await page.request.get('/api/check_session.php')).status()).toBe(401);
 await login(page,'patient_a');await page.goto('/index');await page.evaluate(()=>handleLogout());await page.waitForURL(/login/);expect((await page.request.get('/api/check_session.php')).status()).toBe(401);
 expect(errors).toEqual([]);
});
