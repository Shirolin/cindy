import assert from 'node:assert/strict';

export default {
  name: 'bot-status-avatar',
  entry: './status-avatar-fixture.tsx',
  viewport: { width: 360, height: 160 },
  real: 'BotAvatar status portraits: reduced-motion replacement, cross-fade hand-over and the registered done pop',
  notCovered: 'Sidebar row layout and settings rows (teammates-section), the Bot\'s own uploaded portraits, and the artwork itself',
  cases: {
    default: {
      about: 'Reduced motion replaces the portrait in place: one layer, no fade, no pop',
    },
    motion: {
      about: 'With motion enabled the new portrait cross-fades over the old one and the old layer leaves',
    },
    'done-pop': {
      about: 'With motion enabled, entering done pops the avatar once and never on the first paint',
    },
  },
  async check(page, ui) {
    const avatar = page.locator('[data-status-avatar]');
    const images = avatar.locator('img');
    const playsMotion = ui.case !== 'default';
    if (playsMotion) {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.reload();
      await page.waitForFunction(() => window.__uiPage?.ready);
    }

    assert.equal(await images.count(), 1, 'the first paint shows one portrait');
    assert.equal(await avatar.locator('.status-artwork-in').count(), 0, 'the first paint never fades');
    assert.equal(await avatar.locator('.status-artwork-done-pop').count(), 0, 'the first paint never pops');

    if (ui.case === 'done-pop') {
      await page.getByRole('button', { name: 'done', exact: true }).click();
      assert.equal(await avatar.locator('.status-artwork-done-pop').count(), 1, 'entering done pops the avatar');
      await ui.capture('pop');
      await page.waitForFunction(() => !document.querySelector('.status-artwork-done-pop'), null, { timeout: 3000 });
      assert.equal(await avatar.locator('.status-artwork-done-pop').count(), 0, 'the pop ends by itself');
    } else {
      await page.getByRole('button', { name: 'running', exact: true }).click();
      assert.equal(
        await avatar.locator('img[data-bot-status-artwork="running"]').count(),
        1,
        'the newest layer answers status lookups',
      );
      if (playsMotion) {
        assert.equal(await images.count(), 2, 'the outgoing portrait stays while the new one fades in');
        await page.waitForSelector('[data-status-avatar] .status-artwork-in', { timeout: 2000 });
        await ui.capture('fade');
      } else {
        assert.equal(await images.count(), 1, 'reduced motion replaces the portrait in place');
      }
    }

    await page.waitForFunction(() => document.querySelectorAll('[data-status-avatar] img').length === 1, null, {
      timeout: 3000,
    });
    if (ui.case !== 'done-pop') {
      const root = page.locator('[data-status-avatar] > span');
      assert.equal(await root.evaluate((node) => node.className.includes('status-artwork-breathing')), true);
      const animation = await root.evaluate((node) => getComputedStyle(node).animationName);
      if (playsMotion) {
        assert.match(animation, /status-artwork-breathing/);
        const before = await root.evaluate((node) => getComputedStyle(node).opacity);
        await page.waitForTimeout(700);
        const after = await root.evaluate((node) => getComputedStyle(node).opacity);
        assert.notEqual(before, after, 'the running portrait actually breathes');
      } else {
        assert.equal(animation, 'none', 'reduced motion stops the breathing');
      }
    }
    assert.equal(
      await images.first().getAttribute('data-bot-status-artwork'),
      ui.case === 'done-pop' ? 'done' : 'running',
      'the swap settles on the new portrait',
    );
    await ui.capture('settled');
  },
};
