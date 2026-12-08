// 관리자 읽기 모듈 단위 테스트 — userState의 카탈로그 미등록·은퇴 ID 안전 한글 폴백을 검증한다.
import { describe, expect, it, vi } from 'vitest';
import type { Executor } from '../_db/client.js';
import { ARTIFACTS } from '../../src/game/content/artifacts.js';
import { RECIPES } from '../../src/game/content/cooking.js';
import { FISH } from '../../src/game/content/fish.js';
import { SPOTS } from '../../src/game/content/spots.js';
import { ZONES } from '../../src/game/content/zones.js';
import { userState } from './admin.js';

const UID = '00000000-0000-4000-8000-000000000123';

describe('admin userState 카탈로그 안전 한글 폴백', () => {
  it('등록된 유물·레시피·수역·어종·수배 구역은 한글명을 반환하고 미등록 센티넬 ID는 안전 한글 기본명으로 폴백한다', async () => {
    const validArtifact = ARTIFACTS[0];
    const validRecipe = RECIPES[0];
    const validFish = FISH[0];
    const validSpot = SPOTS[0];
    const validZone = ZONES[0];

    const db = {
      execute: vi.fn(async () => ({
        rows: [{
          has_save: true,
          data: {
            artifacts: [validArtifact.id, 'sentinel-unknown-artifact'],
            artifactLevels: { [validArtifact.id]: 2, 'sentinel-unknown-artifact': 1 },
            hats: [],
            costumes: [],
            boatSkins: [],
            look: {},
            items: {},
            cooking: {
              id: 'cook-1',
              recipe: 'sentinel-unknown-recipe-progress',
              count: 1,
              startedAt: '2026-12-01T00:00:00.000Z',
            },
            cookingQueue: [
              { id: 'q-1', recipe: validRecipe.id, count: 2 },
              { id: 'q-2', recipe: 'sentinel-unknown-recipe-queue', count: 1 },
            ],
            slots: {
              lunch: { id: 'sentinel-unknown-slot-lunch', endsAt: '2026-12-02T00:00:00.000Z' },
              bait: { id: validRecipe.id, endsAt: '2026-12-02T00:00:00.000Z' },
            },
            visited: ['village'],
            coupons: [],
          },
          records: [],
          cleared_named: [],
          instances: { bag: 2, exhibit: 0 },
          recent_bag: [
            {
              uid: 'fish-1',
              fish_id: validFish.id,
              form: 'normal',
              size: 30,
              caught_at: '2026-12-01T00:00:00.000Z',
              spot: validSpot.id,
              locked: false,
            },
            {
              uid: 'fish-2',
              fish_id: 'sentinel-unknown-fish',
              form: 'normal',
              size: 25,
              caught_at: '2026-12-01T00:01:00.000Z',
              spot: 'sentinel-unknown-spot',
              locked: false,
            },
          ],
          bounty_progress: [
            {
              quest_id: 'q-valid',
              zone: validZone.id,
              progress: 1,
              started_at: '2026-12-01T00:00:00.000Z',
            },
            {
              quest_id: 'q-sentinel',
              zone: 'sentinel-unknown-zone',
              progress: 2,
              started_at: '2026-12-01T00:01:00.000Z',
            },
          ],
          bounty_tickets: [],
          active_sessions: 1,
          counters: {},
        }],
      })),
    } as unknown as Executor;

    const result = await userState(db, UID) as {
      artifacts: { owned: Array<{ id: string; name: string }> };
      cooking: {
        inProgress: { recipe: string; name: string } | null;
        queue: Array<{ recipe: string; name: string }>;
        slots: {
          lunch: { id: string; name: string } | null;
          bait: { id: string; name: string } | null;
        };
      };
      instances: {
        recentBag: Array<{ fishId: string; name: string; spot: string | null }>;
      };
      progression: {
        bountyProgress: Array<{ questId: string; zone: string }>;
      };
    };

    expect(result.artifacts.owned).toEqual([
      expect.objectContaining({ id: validArtifact.id, name: validArtifact.name }),
      expect.objectContaining({ id: 'sentinel-unknown-artifact', name: '알 수 없는 유물' }),
    ]);
    expect(result.cooking.inProgress).toMatchObject({
      recipe: 'sentinel-unknown-recipe-progress',
      name: '알 수 없는 레시피',
    });
    expect(result.cooking.queue).toEqual([
      expect.objectContaining({ recipe: validRecipe.id, name: validRecipe.name }),
      expect.objectContaining({ recipe: 'sentinel-unknown-recipe-queue', name: '알 수 없는 레시피' }),
    ]);
    expect(result.cooking.slots.lunch).toMatchObject({
      id: 'sentinel-unknown-slot-lunch',
      name: '알 수 없는 레시피',
    });
    expect(result.cooking.slots.bait).toMatchObject({
      id: validRecipe.id,
      name: validRecipe.name,
    });
    expect(result.instances.recentBag).toEqual([
      expect.objectContaining({ fishId: validFish.id, name: validFish.name, spot: validSpot.name }),
      expect.objectContaining({ fishId: 'sentinel-unknown-fish', name: '알 수 없는 물고기', spot: '알 수 없는 수역' }),
    ]);
    expect(result.progression.bountyProgress).toEqual([
      expect.objectContaining({ questId: 'q-valid', zone: validZone.name }),
      expect.objectContaining({ questId: 'q-sentinel', zone: '알 수 없는 해역' }),
    ]);
  });
});
