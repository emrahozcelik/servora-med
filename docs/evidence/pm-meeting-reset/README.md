# Accepted meeting reset · 17 December 2026

A manager reschedules an accepted sales visit with an open customer postponement request in the Job Detail recovery drawer used by the Intervention Center. No customer records or production writes. The browser uses the real AppShell and CSS with synthetic HTTP responses, a fixed clock (2026-11-26T11:00:00Z), tr-TR and Europe/Istanbul. The Fastify test in `server/tests/pm-meeting-held-postgres.test.ts` independently executes PATCH against PostgreSQL 17, including the overdue reason requirement.

| 390 × 844 | Before | After |
| --- | --- | --- |
| Meeting confirmation | [Question](before-phone-question.png) | [Question](after-phone-question.png) |
| Request handling | [Optional closure](before-phone-preview.png) | [Atomic closure](after-phone-preview.png) |

[Date picker](after-phone-wheel.png) · [Saving](after-phone-pending.png) · [Success](after-phone-saved.png) · [Desktop](after-desktop-question.png) · [Before measurements](before.log) · [After measurements](after.log)

The submit button was enabled without a meeting answer in all seven baseline cases. The candidate blocks an empty or positive answer, accepts a negative answer, sends one PATCH with the matching request ID and RESCHEDULED, disables repeat submission and closes the drawer on success. Component tests also cover unknown answers, staff transfer, past-start confirmation and optional resolution outside the guard. No horizontal overflow in the measured document, dialog, form, fieldsets or conditional fields. Minimum answer label height 46.78 CSS px. Chromium 140.0.7339.186 via Playwright. Cases from `matrixSamples` cover 320 × 800, 390 × 844, 768 × 1024, 1440 × 900, 200% root text, 320 × 225 at DPR 4 for reflow and reduced motion. The last two emulations do not establish physical iOS, native browser zoom or screen reader behavior.

## Reproduction

Run from web/ after npm ci. Use the fixture below for both trees. Baseline f831144b284cb99266269312b839c0198c68f212 uses VARIANT=before. Candidate 024ac5731f2b7ea94c07c3e3bd54cafb0e722aaa uses VARIANT=after. Only test coverage changed after candidate captures. The temporary runner reuses the existing harness through browser launch and substitutes this scenario for the full matrix loop. The logs preserve the measured results. Only representative images are retained.

```sh
python3 - <<'PY'
from pathlib import Path
lines = Path('scripts/connected-workflows-recovery-acceptance.mjs').read_text().splitlines()
lines[1160] = "    const send = (json, status = 200) => route.fulfill({ json, status, headers:{'x-job-outcome-review':'1'} });"
lines.insert(1163, "    if(method === 'GET' && path===jobPath+'/outcome-review') return send({actions:[],resetCheck:serverJob.status==='ACCEPTED',jobVersion:serverJob.version,reviewId:null,reviewVersion:0,proof:'proof',items:[],reason:null});")
Path('scripts/.pm-reset.mjs').write_text("\n".join(lines[:4179])+"\n")
PY
cat >>scripts/.pm-reset.mjs <<'SCENARIO'
    const variant = process.env.VARIANT;
    for (const sample of matrixSamples) {
      const jobOverride = buildScenarioJob('sales-meeting-change-request');
      jobOverride.outcomeReader = true;
      jobOverride.changeRequest.reasonCode='CUSTOMER_POSTPONED';
      jobOverride.changeRequest.reasonText='Müşteri yeni tarih istedi.';
      const test = await openCase(browser,url,{...sample,jobOverride,holdPending:true});
      const {page,context,mutations,unexpected,errors}=test;
      page.setDefaultTimeout(5500);
      const d=await openDrawer(page);
      const submit=d.locator('[data-recovery-submit]');
      const shot=async key=>page.screenshot({path:evidence+'/'+sample.name+'-'+key+'.png'});
      try{
        await d.locator('input[value=RESCHEDULE]').check();
        const opts=d.locator('input[name=meeting-held-before-reset]');
        await opts.first().focus();
        await opts.first().evaluate(el=>el.closest('fieldset').scrollIntoView({block:'center'}));
        await shot('question');
        const blocked=await submit.isDisabled();
        const sizes=await opts.evaluateAll(ns=>ns.map(n=>n.closest('label').getBoundingClientRect().height));
        const overflow=async()=>d.evaluate(el=>Math.max(document.documentElement.scrollWidth-innerWidth,...[el,...el.querySelectorAll('form,fieldset,.manager-recovery-fields')].map(e=>e.scrollWidth-e.clientWidth)));
        const firstOverflow=await overflow();
        if(variant==='after') {
          assert.ok(blocked && Math.min(...sizes)>=44);
          await page.keyboard.press('Space');
          assert.ok(await submit.isDisabled());
        }
        await opts.nth(1).check();
        assert.ok(await submit.isEnabled());
        const trigger=d.locator('.wheel-field-trigger').first();
        if(sample.name==='phone'){
          await trigger.click();await page.locator('[data-servora-wheel-sheet]').waitFor();
          await shot('wheel');await page.keyboard.press('Escape');
          await page.locator('[data-servora-wheel-sheet]').waitFor({state:'hidden'});
        }
        await d.locator('.schedule-quick-chips button').first().click();
        const preview=d.locator('[data-recovery-preview]');
        await preview.evaluate(el=>el.scrollIntoView({block:'end'}));
        await shot('preview');
        const maxOverflow=Math.max(firstOverflow,await overflow());
        console.log(sample.name, {blocked,sizes,maxOverflow,unexpected,errors});
        if(variant==='after'){
          assert.ok(maxOverflow<=1);
          assert.match(await preview.innerText(),/Yeniden planlandı/);
          await submit.click();
          await page.waitForTimeout(180);
          assert.equal(mutations.length,1);assert.equal(mutations[0].body.meetingNotHeld,true);
          assert.equal(mutations[0].body.changeRequestResolution.changeRequestId,jobOverride.changeRequest.id);
          assert.equal(mutations[0].body.changeRequestResolution.resolution,'RESCHEDULED');
          assert.ok(await submit.isDisabled());
          await shot('pending');test.release();await d.waitFor({state:'hidden'});await page.waitForTimeout(250);await shot('saved');
          assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
        }
      }catch(e){await shot('failed');console.error(unexpected, errors, mutations, (await d.innerText().catch(()=>'' )).slice(-600));throw e}
      await context.close();
    }
} finally {await browser?.close();await vite.close()}
SCENARIO
VARIANT=after FLEET_EVIDENCE_DIR=../.ui-evidence/meeting-reset node scripts/.pm-reset.mjs
```
