// udemy_auto.js
// SAFE DEMO: automates login and video playback progression for Udemy courses.
// DOES NOT submit quizzes, mark final completion, or bypass 2FA/CAPTCHA.
// Use only on accounts you own.

const { chromium } = require('playwright');
const readline = require('readline');

const UDEMY_BASE = 'https://www.udemy.com';
const EMAIL = "pavankumart7052@gmail.com";
const PLAYBACK_RATE = parseFloat(process.env.UD_PLAYBACK_RATE || '1.75');
const COURSE_URL = "https://www.udemy.com/course/complete-guitar-system-beginner-to-advanced/learn/lecture/239625?start=0#overview";

if (!EMAIL) {
  console.error('Set UD_EMAIL environment variable before running.');
  process.exit(1);
}
if (!COURSE_URL) {
  console.error('Usage: node udemy_auto.js "https://www.udemy.com/course/your-course-slug/"');
  process.exit(1);
}

function waitForEnter(promptMsg = 'Press Enter to continue...') {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(promptMsg, () => { rl.close(); resolve(); }));
}

async function promptForOtp(promptMsg = 'Enter the Udemy login code sent to your email (digits only), then press Enter: ') {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(promptMsg, (code) => { rl.close(); resolve(code.trim()); }));
}

(async () => {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  try {
    console.log('Go to Udemy home...');
    await page.goto(UDEMY_BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Click login link (selectors can vary)
    try {
      const loginBtn = await page.$('a[data-purpose="login-link"], a[href*="/join/login-popup/"], text=Log in');
      if (loginBtn) await loginBtn.click();
    } catch (e) { /* ignore - we'll navigate directly */ }

    // Fallback: go to login page directly
    await page.goto('https://www.udemy.com/join/login-popup/', { waitUntil: 'domcontentloaded' });

    // Wait for email field
    await page.waitForSelector('input[name="email"], input#id_login_email', { timeout: 20000 });

    // Fill email and proceed (Udemy commonly uses email + OTP flow)
    try {
      await page.fill('input[name="email"], input#id_login_email', EMAIL, { timeout: 10000 });

      // Click continue/submit for email-only step
      const continueLocators = [
        page.getByRole('button', { name: /Continue/i }),
        page.locator('button[type="submit"]'),
        page.locator('button[data-purpose*="login"], button[data-purpose*="continue"]'),
        page.getByText('Continue with email', { exact: false })
      ];
      let clickedContinue = false;
      for (const locator of continueLocators) {
        try {
          const target = locator.first();
          if (await target.isVisible()) {
            await target.click().catch(()=>{});
            await Promise.race([
              page.waitForSelector('input[name="otp"], input[autocomplete="one-time-code"], input[type="tel"]', { timeout: 30000 }).catch(()=>{}),
              page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(()=>{}),
              page.waitForLoadState('networkidle', { timeout: 30000 }).catch(()=>{})
            ]);
            clickedContinue = true;
            break;
          }
        } catch (_) { /* ignore */ }
      }

      if (!clickedContinue) {
        // Fallback: press Enter in the email field to submit
        try {
          const emailField = await page.$('input[name="email"], input#id_login_email');
          if (emailField) {
            await emailField.press('Enter');
            await Promise.race([
              page.waitForSelector('input[name="otp"], input[autocomplete="one-time-code"], input[type="tel"]', { timeout: 30000 }).catch(()=>{}),
              page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(()=>{}),
              page.waitForLoadState('networkidle', { timeout: 30000 }).catch(()=>{})
            ]);
            clickedContinue = true;
          }
        } catch (e) { /* ignore */ }
      }

      if (!clickedContinue) {
        console.warn('Continue was not triggered automatically; please click Continue in the browser.');
        await waitForEnter('After clicking Continue on Udemy login, press Enter here...');
      }

      // Detect whether we landed on OTP step
      let onOtp = false;
      try {
        await Promise.race([
          page.waitForSelector('input[name="otp"], input[autocomplete="one-time-code"], input[type="tel"]', { timeout: 30000 }),
          page.waitForSelector('text=Enter the code, text=Check your email, text=Verification code', { timeout: 30000 })
        ]);
        onOtp = true;
      } catch (_) {
        onOtp = false;
      }

      if (onOtp) {
        console.log('Email + OTP flow detected. Please enter the code sent to your email.');
        const code = await promptForOtp();
        if (!code) {
          console.warn('No code entered. You can enter the code manually in the browser.');
          await waitForEnter('After completing OTP in the browser, press Enter to continue...');
        } else {
          // Try single OTP input first
          const singleOtp = await page.$('input[name="otp"], input[autocomplete="one-time-code"], input[data-purpose*="otp"]');
          if (singleOtp) {
            await singleOtp.fill(code);
          } else {
            // Multi-input OTP (e.g., 6 separate boxes)
            const otpInputs = await page.$$('input[type="tel"], input[aria-label*="digit"], input[name^="otp"]');
            if (otpInputs && otpInputs.length > 0) {
              const digits = code.replace(/\D/g, '').split('');
              for (let i = 0; i < otpInputs.length && i < digits.length; i++) {
                await otpInputs[i].fill(digits[i]);
              }
            } else {
              console.warn('Could not find OTP inputs automatically. Please enter the code in the browser.');
              await waitForEnter('After completing OTP in the browser, press Enter to continue...');
            }
          }

          // Submit OTP
          const submitLocators = [
            page.getByRole('button', { name: /Verify|Continue/i }),
            page.locator('button[type="submit"]'),
            page.locator('button[data-purpose*="verify"], button[data-purpose*="continue"], button[data-purpose*="login"]'),
            page.getByText('Verify', { exact: false }),
            page.getByText('Continue', { exact: false })
          ];
          for (const locator of submitLocators) {
            try {
              const target = locator.first();
              if (await target.isVisible()) {
                await target.click().catch(()=>{});
                await Promise.race([
                  page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(()=>{}),
                  page.waitForLoadState('networkidle', { timeout: 30000 }).catch(()=>{})
                ]);
                break;
              }
            } catch (_) { /* ignore */ }
          }

          // After submitting OTP, wait until logged in (avatar/user menu appears) or redirect to course
          await Promise.race([
            page.waitForSelector('[data-purpose*="user-menu"], [data-purpose*="profile-dropdown"], img[alt*="avatar"], button[aria-label*="Account"]', { timeout: 30000 }).catch(()=>{}),
            page.waitForURL(/udemy\.com\/(course|home|join)/, { timeout: 30000 }).catch(()=>{})
          ]);
        }
      } else {
        console.warn('OTP inputs not detected. Please complete login in the browser (check email for code).');
        await waitForEnter('After completing OTP in the browser, press Enter to continue...');
      }
    } catch (e) {
      console.warn('Login step had an issue:', e.message);
      await waitForEnter('If login is required, please complete in browser, then press Enter here...');
    }

    // Detect 2FA/CAPTCHA
    const captchaOr2fa = await page.$('text=Enter the code|text=captcha|input[name="otp"]');
    if (captchaOr2fa) {
      console.log('Detected possible 2FA/CAPTCHA. Please complete it manually in the browser.');
      await waitForEnter('After completing verification, press Enter here to continue...');
    }

    console.log('Navigating to course URL:', COURSE_URL);
    await page.goto(COURSE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Click curriculum / start course - curriculum link selectors may vary
    try {
      // If course has a "Start course" or "Continue course" button visible, click it.
      const startBtn = await page.$('a[data-purpose="go-to-curriculum"], a[data-purpose="start-course"], text=Start course, text=Continue course');
      if (startBtn) {
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(()=>{}),
          startBtn.click().catch(()=>{})
        ]);
      }
    } catch (e) {
      // ignore, we'll try to open curriculum directly
    }

    // Try to navigate to the curriculum/player directly:
    // Udemy course lecture pages usually contain "/learn/lecture/" or embed players under course slug + "learn".
    if (!page.url().includes('/learn/')) {
      const curriculumUrl = COURSE_URL.replace(/\/+$/, '') + '/learn/lecture/'; // rough guess
      try {
        await page.goto(curriculumUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      } catch (e) { /* ignore */ }
    }

    // Main loop: play video lectures, auto-advance; stop for non-video items.
    let stuckCounter = 0;
    while (true) {
      console.log('Waiting for lecture/player area...');
      // Wait for main player container (selectors may need tweaking)
      await page.waitForTimeout(2000); // short delay to let dynamic content load

      // Detect if the current lesson is a video by looking for a <video> tag or udemy player container
      const hasHTML5Video = await page.$('video');
      const hasPlayerIframe = await page.$('iframe[src*="udemy"], div[class*="player"]');

      if (hasHTML5Video) {
        console.log('HTML5 video detected. Setting playback rate to', PLAYBACK_RATE);
        // Set playback rate and play
        try {
          await page.evaluate((rate) => {
            const v = document.querySelector('video');
            if (v) {
              try { v.playbackRate = rate; } catch (e) {}
              try { v.play(); } catch (e) {}
            }
          }, PLAYBACK_RATE);

          // Wait until video ends - poll for ended state
          let ended = false;
          const maxLectureTimeoutMs = 1000 * 60 * 60; // 1 hour safety cap per lecture
          const start = Date.now();
          while (!ended && Date.now() - start < maxLectureTimeoutMs) {
            ended = await page.evaluate(() => {
              const v = document.querySelector('video');
              return v ? v.ended : false;
            });
            if (!ended) await page.waitForTimeout(2000);
          }
          if (!ended) {
            console.warn('Lecture did not report ended within timeout. Pausing so you can inspect.');
            await waitForEnter('If you want to continue, press Enter; otherwise close the browser manually.');
          } else {
            console.log('Lecture finished.');
          }
        } catch (err) {
          console.warn('Error controlling video playback:', err.message);
          await waitForEnter('Manual intervention needed. Press Enter when ready to continue.');
        }

        // Try to click Next Lecture
        // Udemy usually has a "Next" button or a sidebar link with "Next lecture" anchor
        const nextSelectors = [
          'button[aria-label*="Next"], button[aria-label="Next lecture"], a[data-purpose="go-to-next-lecture"]',
          'a[rel="next"]', 'button[aria-label*="Next lecture"]', 'a.ud-btn-next'
        ];
        let advanced = false;
        for (const sel of nextSelectors) {
          try {
            const btn = await page.$(sel);
            if (btn) {
              console.log('Clicking next with selector:', sel);
              await Promise.all([
                page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(()=>{}),
                btn.click().catch(()=>{})
              ]);
              advanced = true;
              break;
            }
          } catch (e) { /* ignore */ }
        }

        if (!advanced) {
          // Try the sidebar: find the next lesson link
          try {
            const currentActive = await page.$('.curriculum-item--active, .is-active, li.is-current, li[data-purpose="curriculum-item--active"]');
            if (currentActive) {
              // find next sibling anchor
              const nextLink = await page.evaluateHandle((node) => {
                // try sibling or parent-list traversal
                let next = node.nextElementSibling;
                while (next) {
                  const a = next.querySelector('a[href*="/learn/lecture/"]');
                  if (a) return a;
                  next = next.nextElementSibling;
                }
                // fallback to searching for next anchor with different heuristics
                const anchors = document.querySelectorAll('a[href*="/learn/lecture/"]');
                for (const a of anchors) {
                  if (a.getAttribute('aria-current') === 'false' || !a.classList.contains('is-complete')) {
                    return a;
                  }
                }
                return null;
              }, currentActive);

              if (nextLink) {
                await nextLink.asElement().click().catch(()=>{});
                await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(()=>{});
                advanced = true;
              }
            }
          } catch (e) { /* ignore */ }
        }

        if (!advanced) {
          console.log('Could not auto-advance to next lecture automatically. Pausing for manual navigation.');
          await waitForEnter('Navigate to the next lecture in the browser, then press Enter here to continue.');
        }

      } else if (hasPlayerIframe) {
        // iframe-based player (might be a custom player) — try to interact similarly or pause
        console.log('Player iframe or custom player detected. Attempting to set playback rate inside iframe if possible.');
        try {
          // Attempt to set playbackRate on any video inside iframes
          const frames = page.frames();
          let manipulated = false;
          for (const f of frames) {
            try {
              const hasV = await f.$('video');
              if (hasV) {
                await f.evaluate((rate) => {
                  const v = document.querySelector('video');
                  if (v) {
                    try { v.playbackRate = rate; } catch (e) {}
                    try { v.play(); } catch (e) {}
                  }
                }, PLAYBACK_RATE);
                manipulated = true;
                break;
              }
            } catch (e) {}
          }
          if (!manipulated) {
            console.log('Could not control iframe video programmatically. Pausing for manual play.');
            await waitForEnter('Please click play in the iframe player and when lecture finishes press Enter here.');
          } else {
            // We won't reliably detect ended inside iframe — ask user to press Enter after lecture finishes
            await waitForEnter('Playback rate set in iframe. Press Enter after the lecture finishes to continue to next lecture.');
          }
        } catch (e) {
          console.warn('Error handling iframe player:', e.message);
          await waitForEnter('Manual play required. Press Enter to continue when ready.');
        }

        // try to click next (same logic as earlier)
        // ... reuse next logic (omitted for brevity) - simply ask user to navigate manually
        console.log('Auto-advance from iframe players is unreliable. Please navigate to next lecture manually if needed.');
        await waitForEnter('Navigate to next lecture, then press Enter to continue.');
      } else {
        // Not a video (quiz/article/assignment) — pause and notify user
        console.log('This lesson does not appear to be a video (likely quiz/article/assignment).');
        console.log('For quizzes/assignments, script will NOT submit answers. Please handle manually.');
        await waitForEnter('After you complete or skip this lesson manually in the browser, press Enter to continue.');
      }

      // Safeguard: break if we've looped too many times without progress (prevent infinite loops)
      stuckCounter++;
      if (stuckCounter > 200) {
        console.log('Stopping due to too many iterations. Inspect the page and restart script if needed.');
        break;
      }

      // Optional: allow user to stop the bot anytime
      const shouldContinue = process.env.UD_RUN_CONTINUOUS !== 'false';
      if (!shouldContinue) {
        console.log('UD_RUN_CONTINUOUS is false — stopping automation loop.');
        break;
      }

      // short delay between iterations to allow page to stabilize
      await page.waitForTimeout(1000);
    }

    console.log('Automation loop finished or stopped. Inspect the browser to confirm progress.');
    await waitForEnter('When you are done, press Enter to close the browser.');

  } catch (err) {
    console.error('Error during automation:', err);
    await waitForEnter('An error occurred. Press Enter to close the browser and exit.');
  } finally {
    await browser.close();
    console.log('Browser closed. Script finished.');
    process.exit(0);
  }

})();
