import { describe, expect, it } from 'vitest';
import {
  buildCustomChallengeSharePayload,
  buildDesktopInviteUrl,
  buildFriendRoomSharePayload,
  generateChallengeJoinCode,
  isForbiddenShareUrl,
} from '../src/shared/shareLinks';
import { computeQwertyKeyStates, isKeyGuideAllowed } from '../src/shared/qwertyLayout';
import { generateSequence } from '../src/shared/sequences';

describe('Desktop Share Links, Invite Codes & Key Guide Enforcement', () => {
  it('blocks unsafe javascript: links and builds standalone desktop invite links', () => {
    expect(isForbiddenShareUrl('javascript:alert(1)')).toBe(true);
    expect(isForbiddenShareUrl('http://localhost:5173/?join=K7QX2M')).toBe(false);

    const inviteUrl = buildDesktopInviteUrl('k7qx2m', 'https://atoz.example.com/');
    expect(inviteUrl).toBe('https://atoz.example.com/?join=K7QX2M');

    const payload = buildCustomChallengeSharePayload({
      title: 'uzkay2525 challenges you: Reverse Z→A',
      joinCode: 'K7QX2M',
      ruleLabel: 'Reverse Z→A',
      hostUsername: 'uzkay2525',
      hostTimeMs: 9420,
      timeLeftLabel: '23h left',
      mainPostUrl: 'https://atoz.example.com/',
    });
    expect(payload.url).toBe('https://atoz.example.com/?join=K7QX2M');
    expect(payload.text).toContain('K7QX2M');
    expect(payload.text).toContain('Reverse Z→A');
    expect(payload.text).toContain('9.420s');

    const friend = buildFriendRoomSharePayload({
      code: 'ab12cd',
      todayPostUrl: 'https://atoz.example.com/',
    });
    expect(friend.url).toBe('https://atoz.example.com/?join=AB12CD');
    expect(friend.copyLink).toContain('AB12CD');
  });

  it('generates valid 6-char uppercase alphanumeric join codes', () => {
    const code = generateChallengeJoinCode('cc_test_seed');
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
  });

  it('never enables key guide in any scored mode even if practiceKeyGuideEnabled is true', () => {
    expect(isKeyGuideAllowed({ isPracticeMode: false, practiceKeyGuideEnabled: false })).toBe(false);
    expect(isKeyGuideAllowed({ isPracticeMode: false, practiceKeyGuideEnabled: true })).toBe(false);
    expect(isKeyGuideAllowed({ isPracticeMode: true, practiceKeyGuideEnabled: false })).toBe(false);
    expect(isKeyGuideAllowed({ isPracticeMode: true, practiceKeyGuideEnabled: true })).toBe(true);
  });

  it('never returns active, next, or done states on any scored run (classic or reverse)', () => {
    for (const mode of ['classic', 'reverse'] as const) {
      const seq = generateSequence(mode);
      const states = computeQwertyKeyStates({
        sequence: seq,
        cursor: 5,
        active: true,
        running: true,
        stunned: false,
        recentHitLetter: seq[4],
        showKeyGuide: false,
      });

      for (const [, state] of states.entries()) {
        expect(state).not.toBe('active');
        expect(state).not.toBe('next');
        expect(state).not.toBe('done');
      }
      expect(states.get(seq[4]!)).toBe('just-hit');
      expect(states.get(seq[5]!)).toBe('idle');
    }
  });
});
