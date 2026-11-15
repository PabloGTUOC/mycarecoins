import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGES, LOCALES, DEFAULT_TIME_ZONE, render } from '../src/i18n/messages.js';

describe('i18n messages catalogue integrity', () => {
  const REQUIRED_LANGS = ['en', 'es', 'fr', 'de'];

  function extractPlaceholders(text) {
    if (!text) return new Set();
    const matches = text.match(/\{([a-zA-Z0-9_]+)\}/g);
    if (!matches) return new Set();
    return new Set(matches.map((m) => m.slice(1, -1)));
  }

  test('catalogue has keys and DEFAULT_TIME_ZONE is Europe/Madrid', () => {
    assert.equal(DEFAULT_TIME_ZONE, 'Europe/Madrid');
    assert.ok(Object.keys(MESSAGES).length >= 14);
  });

  for (const [key, langMap] of Object.entries(MESSAGES)) {
    test(`message "${key}" contains all required languages and valid shapes`, () => {
      for (const lang of REQUIRED_LANGS) {
        assert.ok(langMap[lang], `Message "${key}" is missing language "${lang}"`);
        assert.equal(typeof langMap[lang].title, 'string', `"${key}.${lang}.title" must be a string`);
        assert.equal(typeof langMap[lang].body, 'string', `"${key}.${lang}.body" must be a string`);
      }
    });

    test(`message "${key}" has consistent placeholders across all languages`, () => {
      const enTitlePlaceholders = extractPlaceholders(langMap.en.title);
      const enBodyPlaceholders = extractPlaceholders(langMap.en.body);
      const enAll = new Set([...enTitlePlaceholders, ...enBodyPlaceholders]);

      for (const lang of ['es', 'fr', 'de']) {
        const titlePlaceholders = extractPlaceholders(langMap[lang].title);
        const bodyPlaceholders = extractPlaceholders(langMap[lang].body);
        const all = new Set([...titlePlaceholders, ...bodyPlaceholders]);

        assert.deepEqual(
          Array.from(all).sort(),
          Array.from(enAll).sort(),
          `Placeholders mismatch in "${key}" between en and ${lang}`
        );
      }
    });
  }
});

describe('i18n render', () => {
  test('fills placeholders correctly', () => {
    const rendered = render('activityCompleted', 'en', { title: 'Clean kitchen' });
    assert.equal(rendered.title, 'Activity completed');
    assert.equal(rendered.body, '"Clean kitchen" has just been completed.');

    const renderedEs = render('activityCompleted', 'es', { title: 'Limpiar cocina' });
    assert.equal(renderedEs.title, 'Actividad completada');
    assert.equal(renderedEs.body, '«Limpiar cocina» acaba de completarse.');
  });

  test('falls back to en for null, undefined, or unknown language', () => {
    const fallbackNull = render('activityValidated', null, { coins: 50 });
    assert.equal(fallbackNull.title, 'Activity validated!');
    assert.equal(fallbackNull.body, 'Your activity was approved. You earned 50 coins.');

    const fallbackUnknown = render('activityValidated', 'it', { coins: 50 });
    assert.equal(fallbackUnknown.title, 'Activity validated!');
    assert.equal(fallbackUnknown.body, 'Your activity was approved. You earned 50 coins.');
  });

  test('formats when parameter in the given time zone (e.g. 2026-11-15T17:00:00Z -> 18:00 for Europe/Madrid)', () => {
    // In UTC, 17:00:00Z is 18:00 in Europe/Madrid (UTC+1 in winter)
    const isoString = '2026-11-15T17:00:00Z';
    const renderedEs = render('activityScheduled', 'es', { title: 'Cena', when: isoString }, 'Europe/Madrid');
    assert.ok(renderedEs.body.includes('18:00'), `Expected "18:00" in rendered body, got: ${renderedEs.body}`);

    // Fallback to DEFAULT_TIME_ZONE when timeZone is null
    const renderedWithDefaultTz = render('activityScheduled', 'es', { title: 'Cena', when: isoString }, null);
    assert.ok(renderedWithDefaultTz.body.includes('18:00'), `Expected "18:00" in default time zone body, got: ${renderedWithDefaultTz.body}`);

    // In Europe/London (UTC+0 in winter), 17:00:00Z is 17:00
    const renderedLondon = render('activityScheduled', 'es', { title: 'Cena', when: isoString }, 'Europe/London');
    assert.ok(renderedLondon.body.includes('17:00'), `Expected "17:00" for London, got: ${renderedLondon.body}`);
  });

  test('formats personal time series and single correctly', () => {
    const single = render('personalTimeCovered', 'en', { title: 'Yoga', when: '2026-11-15T17:00:00Z' }, 'Europe/Madrid');
    assert.equal(single.title, 'Your personal time is covered');
    assert.ok(single.body.includes('"Yoga"'));

    const series = render('personalTimeCoveredSeries', 'es', { title: 'Gimnasio', created: 3, total: 4 });
    assert.equal(series.title, 'Tu tiempo personal está cubierto');
    assert.equal(series.body, 'Se aceptó «Gimnasio» — 3 de 4 veces.');
  });

  test('throws for unknown message key', () => {
    assert.throws(() => render('nonExistentKey', 'en'), /Unknown message key/);
  });
});
