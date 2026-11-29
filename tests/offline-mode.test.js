import { vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

beforeAll(() => {
  injectScript('src/ai/offline-mode.js');
});

describe('OfflineMode', () => {
  it('answers math, unit conversion, and knowledge-base requests without a network', () => {
    expect(OfflineMode.getResponse('5 + 3')).toMatchObject({ success: true, mode: 'offline' });
    expect(OfflineMode.getResponse('5 + 3').content).toContain('8');
    expect(OfflineMode.getResponse('10 km to mi').content).toMatch(/6\.21/);
    expect(OfflineMode.getResponse('help').content.toLowerCase()).toContain('offline');
  });

  it.each([
    ['5 km to miles', '5 km = 3.1069 mi'],
    ['10 km to miles', '10 km = 6.2137 mi'],
    ['100 F to C', '100°F = 37.78°C'],
    ['5 公里 to 英里', '5 km = 3.1069 mi'],
    ['10 公里 to 英里', '10 km = 6.2137 mi'],
    ['100 华氏度 to 摄氏度', '100°F = 37.78°C']
  ])('converts the help-text example %s successfully', (query, content) => {
    expect(OfflineMode.getResponse(query)).toEqual({ success: true, content, mode: 'offline' });
  });

  it('uses the active language for offline acknowledgements', () => {
    const originalI18n = window.i18n;
    window.i18n = { ...(originalI18n || {}), currentLanguage: () => 'zh' };

    try {
      expect(OfflineMode.getAcknowledgment().content).toContain('离线');
    } finally {
      window.i18n = originalI18n;
    }
  });

  it.each([
    ['5 mm to cm', '5 mm = 0.5 cm'],
    ['10 yd to m', '10 yd = 9.144 m'],
    ['1 mg to g', '1 mg = 0.001 g'],
    ['1 ton to kg', '1 ton = 907.1847 kg'],
    ['5 毫米 to 厘米', '5 mm = 0.5 cm'],
    ['10 码 to 米', '10 yd = 9.144 m'],
    ['1 毫克 to 克', '1 mg = 0.001 g'],
    ['1 吨 to 千克', '1 ton = 907.1847 kg'],
    ['1 mm to km', '1 mm = 0.000001 km'],
    ['1 mg to ton', '1 mg = 1.10231e-9 ton'],
    ['100 F to C', '100°F = 37.78°C'],
    ['1 mile to km', '1 mi = 1.6093 km'],
    ['1 km to mile', '1 km = 0.6214 mi']
  ])('converts %s offline', (query, content) => {
    expect(OfflineMode.getResponse(query)).toEqual({ success: true, content, mode: 'offline' });
  });

  it.each([
    ['5 km to kg', 'km', 'kg'],
    ['5 km to constructor', 'km', 'constructor'],
    ['5 km to unknown', 'km', 'unknown'],
    ['5 公里 to unknown', '公里', 'unknown']
  ])('reports %s as a failure with a useful error', (query, from, to) => {
    const result = OfflineMode.getResponse(query);
    expect(result).toMatchObject({ success: false, mode: 'offline' });
    expect(result.error).toContain(`can't convert from ${from} to ${to}`);
    expect(result.content).toBe(result.error);
    expect(result.content).not.toContain('NaN');
  });

  it('keeps non-conversion queries available to the knowledge base', () => {
    expect(OfflineMode.parseConversion('help')).toBeNull();
    expect(OfflineMode.getResponse('help').content).toContain('offline');
  });

  it.each(['3 people in room', '5 constructor to kg', '5 days to go'])(
    'leaves %s to the ordinary fallback', query => {
      expect(OfflineMode.parseConversion(query)).toBeNull();
      expect(OfflineMode.getResponse(query)).toMatchObject({ success: true, mode: 'offline' });
      expect(OfflineMode.getResponse(query).content).toContain('couldn\'t process that specific request');
    }
  );

  it('still matches knowledge-base keys in unknown-source unit queries', () => {
    expect(OfflineMode.parseConversion('5 day to go')).toBeNull();
    expect(OfflineMode.getResponse('5 day to go')).toEqual(OfflineMode.getResponse('day'));
  });

  it('uses the platform CSPRNG when selecting a fact', () => {
    const getRandomValues = vi.fn(values => {
      values[0] = 0;
      return values;
    });
    vi.stubGlobal('crypto', { getRandomValues });

    try {
      expect(OfflineMode.getRandomFact('en')).toContain('The human brain');
      expect(getRandomValues).toHaveBeenCalledWith(expect.any(Uint32Array));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reports division by zero instead of falling back', () => {
    expect(OfflineMode.parseMath('5 / 0')).toContain('division by zero');
    expect(OfflineMode.getResponse('5 / 0').content).toContain('division by zero');
    expect(OfflineMode.getResponse('5/0').content).toContain('division by zero');
    expect(OfflineMode.getResponse('0 / 0').content).toContain('division by zero');
    expect(OfflineMode.parseMath('10 mod 0')).toContain('division by zero');
    expect(OfflineMode.getResponse('10 mod 0').content).toContain('division by zero');
    expect(OfflineMode.parseMath('10 modulo 0')).toContain('division by zero');
    expect(OfflineMode.getResponse('10 modulo 0').content).toContain('division by zero');
  });

  it('keeps tiny math results and rejects overflowing powers', () => {
    expect(OfflineMode.parseMath('0.0000001 + 0')).toBe('The result is: 1e-7');
    expect(OfflineMode.parseMath('0.5 * 0.0000001')).toBe('The result is: 5e-8');
    expect(OfflineMode.parseMath('2 ^ 2000')).toBeNull();
  });

  it('accepts scientific notation operands in arithmetic', () => {
    expect(OfflineMode.parseMath('1e-7 + 0')).toBe('The result is: 1e-7');
    expect(OfflineMode.parseMath('2E3 * 2')).toBe('The result is: 4000');
  });

  it('rejects out-of-range scientific notation operands instead of treating them as Infinity', () => {
    expect(OfflineMode.parseMath('1 / 1e400')).toBeNull();
    expect(OfflineMode.parseMath('1e400 + 1')).toBeNull();
  });

  it('does not match the greeting key inside ordinary prose', () => {
    const proseInputs = ['which option is better', 'something', 'highlight', 'this is a test', 'they', 'today', 'update'];

    proseInputs.forEach(input => {
      const result = OfflineMode.getResponse(input);
      expect(result).toMatchObject({ success: true, mode: 'offline' });
      expect(result.content).not.toContain('Hi there!');
      expect(result.content).toContain('couldn\'t process');
      expect(OfflineMode.matchPattern(input).matched).toBe(false);
    });
  });

  it('still greets on exact greeting keys', () => {
    expect(OfflineMode.getResponse('hi').content).toContain('Hi there!');
    expect(OfflineMode.getResponse('HI').content).toContain('Hi there!');
    expect(OfflineMode.getResponse('hello').content).toContain('Hello!');
  });

  it('still partial-matches Chinese keys when the active language is zh', () => {
    const originalI18n = window.i18n;
    window.i18n = { ...(originalI18n || {}), currentLanguage: () => 'zh' };

    try {
      const help = OfflineMode.getResponse('请帮助我');
      expect(help).toMatchObject({ success: true, mode: 'offline' });
      expect(help.content).toContain('以下是我能帮助的');
      expect(OfflineMode.getResponse('现在几点了').content).toContain('现在是');
    } finally {
      window.i18n = originalI18n;
    }
  });

  it.each(['constructor', 'hasOwnProperty', 'toString', 'valueOf', '__proto__', 'Constructor', 'TOSTRING'])(
    'falls back with a string reply for Object.prototype key input %s (#864)',
    input => {
      expect(OfflineMode.matchPattern(input).matched).toBe(false);

      const result = OfflineMode.getResponse(input);
      expect(result).toMatchObject({ success: true, mode: 'offline' });
      expect(typeof result.content).toBe('string');
      expect(result.content).toContain('couldn\'t process');
      expect(result.content).not.toContain('[object Object]');
    }
  );

  it('falls back with a string reply for prototype keys in Chinese (#864)', () => {
    const originalI18n = window.i18n;
    window.i18n = { ...(originalI18n || {}), currentLanguage: () => 'zh' };

    try {
      const result = OfflineMode.getResponse('constructor');
      expect(result).toMatchObject({ success: true, mode: 'offline' });
      expect(typeof result.content).toBe('string');
      expect(result.content).toContain('无法处理');
      expect(OfflineMode.matchPattern('toString').matched).toBe(false);
    } finally {
      window.i18n = originalI18n;
    }
  });
});
