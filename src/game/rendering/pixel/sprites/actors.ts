// 배우 스프라이트 — 플레이어(도보)/배(항해). 자기 좌표계만 알고 상태를 모른다 (계층: 단위 스프라이트)
import { label, R, UI } from '../common.js';
import type { Ctx } from '../common.js';
import { drawSprite } from '../sprite.js';
import { fieldBoatHand, fieldBoatLayout, nameplateLayout } from './fieldBoat.js';
import { BOAT_PALETTE } from '../../../content/sprites/boatSprites.generated.js';
import {
  FIELD_BOAT_LOWER_SPRITES, FIELD_BOAT_SKIN_LOWER_SPRITES, FIELD_BOAT_SKIN_UPPER_SPRITES, FIELD_BOAT_UPPER_SPRITES,
} from '../../../content/sprites/fieldBoatSprites.js';
import { DEFAULT_LOOK, PANTS_COLORS, SHIRT_COLORS, hatById, isAchievementHat, isEventHat, outfitById } from '../../../content/wardrobe.js';
import { SNOWMAN_PALETTE } from './scenery.js';
import type { Hat, Look } from '../../../content/wardrobe.js';

function drawAnglerChampionHat(ctx: Ctx, x: number, y: number) {
  R(ctx, x - 3, y - 20, 6, 1, '#dcc896');
  R(ctx, x + 3, y - 20, 1, 1, '#5c6673');
  R(ctx, x - 4, y - 19, 1, 1, '#dcc896');
  R(ctx, x - 3, y - 19, 6, 1, '#c9b27c');
  R(ctx, x + 3, y - 19, 2, 1, '#c94a4a');
  R(ctx, x - 4, y - 18, 7, 1, '#38404d');
  R(ctx, x + 3, y - 18, 2, 1, '#eef3f7');
  R(ctx, x - 6, y - 17, 2, 1, '#dcc896');
  R(ctx, x - 4, y - 17, 7, 1, '#c9b27c');
  R(ctx, x + 3, y - 17, 2, 1, '#c94a4a');
  R(ctx, x + 5, y - 17, 1, 1, '#dcc896');
  R(ctx, x - 6, y - 16, 12, 1, '#8c7647');
}

function drawAchievementHat(ctx: Ctx, x: number, y: number, hat: Hat) {
  const c = hat.color;
  const a = hat.accentColor ?? c;
  switch (hat.id) {
    case 'straw-hat':
      R(ctx, x - 2, y - 20, 4, 1, c);
      R(ctx, x - 3, y - 19, 6, 2, c);
      R(ctx, x - 6, y - 17, 12, 1, c);
      return;
    case 'sou-wester':
      R(ctx, x - 4, y - 19, 7, 3, c);
      R(ctx, x - 6, y - 16, 4, 2, c);
      R(ctx, x - 5, y - 17, 2, 1, c);
      R(ctx, x + 2, y - 16, 3, 1, c);
      return;
    case 'coral-bandana':
      R(ctx, x - 3, y - 19, 6, 1, c);
      R(ctx, x - 4, y - 18, 8, 3, c);
      R(ctx, x - 6, y - 17, 2, 1, c);
      R(ctx, x - 5, y - 15, 2, 1, c);
      return;
    case 'saffron-turban':
      R(ctx, x - 3, y - 20, 6, 2, c);
      R(ctx, x - 4, y - 19, 8, 4, c);
      R(ctx, x - 5, y - 18, 1, 2, c);
      R(ctx, x + 4, y - 18, 1, 2, c);
      return;
    case 'worn-tricorn':
      R(ctx, x - 1, y - 20, 2, 1, c);
      R(ctx, x - 3, y - 19, 6, 3, c);
      R(ctx, x - 5, y - 18, 2, 2, c);
      R(ctx, x + 3, y - 18, 2, 2, c);
      R(ctx, x - 4, y - 17, 8, 1, c);
      return;
    case 'fog-beanie':
      R(ctx, x - 3, y - 20, 6, 2, c);
      R(ctx, x - 4, y - 18, 8, 3, c);
      return;
    case 'braid-captain-cap':
      R(ctx, x - 4, y - 20, 8, 3, c);
      R(ctx, x - 4, y - 17, 8, 1, a);
      R(ctx, x + 2, y - 16, 4, 1, c);
      return;
    case 'anchor-beret':
      R(ctx, x - 5, y - 19, 9, 2, c);
      R(ctx, x - 4, y - 17, 8, 1, c);
      R(ctx, x + 2, y - 18, 2, 1, a);
      return;
    case 'watch-sailor-cap':
      R(ctx, x - 3, y - 20, 6, 1, c);
      R(ctx, x - 4, y - 19, 8, 3, c);
      return;
    case 'earflap-cap':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 3, y - 16, 2, 1, c);
      R(ctx, x - 4, y - 16, 2, 2, c);
      R(ctx, x + 2, y - 16, 2, 2, c);
      return;
    case 'measure-band-cap':
      R(ctx, x - 3, y - 20, 6, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x - 3, y - 18, 6, 1, a);
      R(ctx, x - 2, y - 18, 1, 1, c);
      R(ctx, x, y - 18, 1, 1, c);
      R(ctx, x + 2, y - 18, 1, 1, c);
      return;
    case 'iron-hook-hat':
      R(ctx, x - 3, y - 19, 6, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x + 1, y - 19, 2, 1, a);
      R(ctx, x + 2, y - 18, 1, 2, a);
      return;
    case 'lure-bucket-hat':
      R(ctx, x - 3, y - 19, 6, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x + 1, y - 18, 2, 1, a);
      return;
    case 'harpooner-pillbox':
      R(ctx, x - 5, y - 19, 10, 1, c);
      R(ctx, x - 4, y - 19, 8, 3, c);
      return;
    case 'shipowner-bowler':
      R(ctx, x - 3, y - 20, 6, 3, c);
      R(ctx, x - 3, y - 18, 6, 1, a);
      R(ctx, x - 5, y - 17, 10, 1, c);
      return;
    case 'salt-fisher-cap':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 3, y - 16, 3, 1, c);
      R(ctx, x - 3, y - 18, 2, 1, a);
      R(ctx, x + 1, y - 17, 1, 1, a);
      return;
    case 'crescent-hood':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 5, y - 17, 2, 3, c);
      R(ctx, x + 3, y - 17, 2, 3, c);
      R(ctx, x - 1, y - 18, 2, 1, a);
      R(ctx, x, y - 19, 1, 1, a);
      return;
    case 'ink-hood':
      R(ctx, x - 4, y - 20, 8, 4, c);
      R(ctx, x - 5, y - 17, 2, 3, c);
      R(ctx, x + 3, y - 17, 2, 3, c);
      R(ctx, x - 4, y - 17, 8, 1, a);
      return;
    case 'polar-beret':
      R(ctx, x - 5, y - 19, 10, 2, c);
      R(ctx, x - 4, y - 17, 8, 1, c);
      R(ctx, x - 2, y - 18, 2, 1, a);
      R(ctx, x - 1, y - 19, 1, 1, a);
      return;
    case 'polar-knit-cap':
      R(ctx, x - 3, y - 20, 6, 2, c);
      R(ctx, x - 4, y - 18, 8, 3, c);
      R(ctx, x - 4, y - 16, 8, 1, a);
      return;
    case 'strait-night-cap':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 2, y - 16, 4, 1, a);
      R(ctx, x - 3, y - 18, 2, 1, a);
      return;
    case 'inkglass-beanie':
      R(ctx, x - 3, y - 20, 6, 2, c);
      R(ctx, x - 4, y - 18, 8, 2, c);
      R(ctx, x - 4, y - 16, 8, 1, a);
      R(ctx, x + 1, y - 19, 2, 1, a);
      return;
    case 'lookout-storm-hat':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 6, y - 16, 3, 2, c);
      R(ctx, x + 3, y - 16, 3, 1, c);
      R(ctx, x - 4, y - 17, 8, 1, a);
      return;
    case 'pitch-lookout-cap':
      R(ctx, x - 4, y - 20, 8, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x + 1, y - 19, 2, 1, a);
      R(ctx, x - 2, y - 18, 1, 1, a);
      return;
    case 'gold-hook-hat':
      R(ctx, x - 3, y - 20, 6, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x + 1, y - 19, 2, 1, a);
      R(ctx, x + 2, y - 18, 1, 2, a);
      return;
    case 'megalodon-work-cap':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 2, y - 16, 4, 1, c);
      R(ctx, x - 3, y - 20, 5, 1, c);
      return;
    case 'megalodon-fin-cap':
      R(ctx, x - 4, y - 18, 8, 2, c);
      R(ctx, x + 3, y - 16, 3, 1, c);
      R(ctx, x - 1, y - 20, 3, 2, a);
      R(ctx, x, y - 20, 1, 1, c);
      return;
    case 'megalodon-silver-visor':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 2, y - 16, 4, 1, a);
      R(ctx, x - 3, y - 18, 6, 1, a);
      return;
    case 'leviathan-dive-hood':
      R(ctx, x - 4, y - 20, 8, 4, c);
      R(ctx, x - 5, y - 18, 1, 4, c);
      R(ctx, x + 4, y - 18, 1, 4, c);
      return;
    case 'leviathan-bell-cap':
      R(ctx, x - 3, y - 20, 6, 1, c);
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 1, y - 18, 2, 2, a);
      return;
    case 'leviathan-serpent-hat':
      R(ctx, x - 4, y - 20, 8, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x - 3, y - 19, 2, 1, a);
      R(ctx, x, y - 18, 2, 1, a);
      R(ctx, x + 2, y - 19, 2, 1, a);
      return;
    case 'ananta-lantern-hood':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 5, y - 17, 1, 3, c);
      R(ctx, x + 4, y - 17, 1, 3, c);
      R(ctx, x - 1, y - 18, 2, 1, a);
      return;
    case 'ananta-rope-cap':
      R(ctx, x - 3, y - 20, 6, 1, c);
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 4, y - 17, 8, 1, a);
      R(ctx, x + 2, y - 16, 2, 1, a);
      return;
    case 'ananta-astrolabe-hat':
      R(ctx, x - 4, y - 20, 8, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x - 1, y - 19, 2, 2, a);
      R(ctx, x - 2, y - 18, 4, 1, a);
      return;
    case 'dunkleos-trawl-hat':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x - 5, y - 16, 2, 1, c);
      return;
    case 'dunkleos-rivet-leather':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 3, y - 18, 1, 1, a);
      R(ctx, x, y - 18, 1, 1, a);
      R(ctx, x + 2, y - 18, 1, 1, a);
      return;
    case 'dunkleos-jaw-helm':
      R(ctx, x - 4, y - 20, 8, 4, c);
      R(ctx, x - 5, y - 18, 1, 3, a);
      R(ctx, x + 4, y - 18, 1, 3, a);
      R(ctx, x - 2, y - 19, 4, 1, a);
      return;
    case 'adamastor-pier-cap':
      R(ctx, x - 4, y - 20, 8, 4, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      return;
    case 'adamastor-storm-hood':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 5, y - 17, 2, 3, c);
      R(ctx, x + 3, y - 17, 2, 3, c);
      R(ctx, x - 3, y - 19, 6, 1, a);
      return;
    case 'adamastor-lantern-hood':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 5, y - 17, 2, 3, c);
      R(ctx, x + 3, y - 17, 2, 3, c);
      R(ctx, x + 4, y - 20, 2, 2, a);
      return;
    case 'jasconius-island-cap':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 3, y - 20, 6, 1, c);
      R(ctx, x - 4, y - 17, 8, 1, a);
      return;
    case 'jasconius-ember-visor':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 2, y - 16, 4, 1, c);
      R(ctx, x - 2, y - 18, 2, 1, a);
      R(ctx, x + 2, y - 17, 2, 1, a);
      return;
    case 'jasconius-rockback-hat':
      R(ctx, x - 5, y - 18, 10, 2, c);
      R(ctx, x - 3, y - 20, 6, 2, a);
      R(ctx, x - 1, y - 20, 2, 1, c);
      return;
    case 'ridge-compass-cap':
      R(ctx, x - 4, y - 20, 8, 3, c);
      R(ctx, x - 5, y - 17, 10, 1, c);
      R(ctx, x - 1, y - 19, 2, 2, a);
      R(ctx, x + 1, y - 18, 1, 1, a);
      return;
    case 'ridge-lantern-cap':
      R(ctx, x - 3, y - 20, 6, 1, c);
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 2, y - 18, 2, 2, a);
      R(ctx, x - 4, y - 17, 6, 1, '#314961');
      return;
    case 'vanishing-hood':
      R(ctx, x - 4, y - 20, 8, 4, c);
      R(ctx, x - 5, y - 17, 2, 3, c);
      R(ctx, x + 3, y - 17, 2, 3, c);
      R(ctx, x - 2, y - 18, 4, 1, a);
      return;
    case 'gloucester-fog-cap':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 2, y - 16, 4, 1, c);
      R(ctx, x - 3, y - 20, 6, 1, '#4f6d75');
      return;
    case 'gloucester-vertebra-visor':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 1, y - 16, 5, 1, a);
      R(ctx, x - 3, y - 19, 1, 2, a);
      R(ctx, x, y - 19, 1, 2, a);
      R(ctx, x + 3, y - 19, 1, 2, a);
      return;
    case 'gloucester-crest-hat':
      R(ctx, x - 3, y - 20, 6, 2, c);
      R(ctx, x - 4, y - 18, 8, 3, c);
      R(ctx, x - 2, y - 20, 1, 2, a);
      R(ctx, x, y - 20, 1, 2, a);
      R(ctx, x + 2, y - 20, 1, 2, a);
      return;
    case 'guabancex-sargasso-hood':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 5, y - 17, 1, 3, c);
      R(ctx, x + 4, y - 17, 1, 3, c);
      R(ctx, x - 4, y - 17, 8, 1, a);
      return;
    case 'guabancex-eye-hat':
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x - 6, y - 16, 3, 2, c);
      R(ctx, x + 3, y - 16, 3, 1, c);
      R(ctx, x - 1, y - 18, 2, 1, a);
      return;
    case 'guabancex-fin-crown':
      R(ctx, x - 5, y - 18, 10, 2, c);
      R(ctx, x - 4, y - 20, 8, 2, c);
      R(ctx, x - 5, y - 20, 1, 2, a);
      R(ctx, x + 4, y - 20, 1, 2, a);
      R(ctx, x - 2, y - 18, 4, 1, a);
      return;
    case 'event-hat-basin-conical':
      R(ctx, x - 2, y - 20, 4, 1, c);
      R(ctx, x - 3, y - 19, 6, 1, c);
      R(ctx, x - 5, y - 18, 10, 1, c);
      R(ctx, x - 6, y - 17, 12, 1, c);
      R(ctx, x - 2, y - 16, 1, 2, a);
      R(ctx, x + 1, y - 16, 1, 2, a);
      return;
    case 'event-hat-abyss-crown':
      R(ctx, x - 5, y - 20, 2, 2, a);
      R(ctx, x - 1, y - 20, 2, 2, c);
      R(ctx, x + 3, y - 20, 2, 2, a);
      R(ctx, x - 4, y - 18, 8, 2, c);
      R(ctx, x - 2, y - 18, 4, 1, a);
      R(ctx, x - 5, y - 17, 10, 1, c);
      return;
    case 'santa-hat':
      R(ctx, x + 1, y - 20, 2, 2, a);
      R(ctx, x - 2, y - 19, 3, 1, c);
      R(ctx, x - 3, y - 18, 6, 1, c);
      R(ctx, x - 4, y - 17, 8, 1, c);
      R(ctx, x - 4, y - 16, 8, 2, a);
      return;
    case 'event-hat-angler-champion':
      drawAnglerChampionHat(ctx, x, y);
      return;
    default:
      R(ctx, x - 4, y - 19, 8, 3, c);
      R(ctx, x + 3, y - 16, 3, 1, c);
  }
}

/** 모자 — (x, y)는 사람의 발 아래 가운데다(모자 좌표계는 사람 그림과 같다). 업적·이벤트 모자는 도형별로, 그 밖의 모자는 덮개와 챙을 한 가지 색으로 그린다 */
export function drawHat(ctx: Ctx, x: number, y: number, hat: Hat) {
  if (isAchievementHat(hat) || isEventHat(hat)) {
    drawAchievementHat(ctx, x, y, hat);
    return;
  }
  const c = hat.color;
  R(ctx, x - 4, y - 19, 8, 3, c);
  R(ctx, x + 3, y - 16, 3, 1, c);
}

/** 머리 — (x, y)는 머리 아래 가운데다. 모자를 함께 그리고, 모자가 없으면 머리카락을 그린다 */
export function drawHead(ctx: Ctx, x: number, y: number, look: Look = DEFAULT_LOOK) {
  if (look.costume !== null) {
    drawCostume(ctx, x, y, look.costume, 'head');
    return;
  }
  R(ctx, x - 3, y - 6, 6, 6, '#ffcc99');
  const hat = hatById(look.hat);
  if (hat) {
    drawHat(ctx, x, y + 10, hat);
  } else {
    R(ctx, x - 4, y - 8, 8, 3, '#8d6e63');
    R(ctx, x - 2, y - 9, 4, 2, '#8d6e63');
  }
}

/** 의상 하나의 몸통·다리 — (x, y)는 발 아래 가운데다.
 *  기본 의상은 고른 팔레트 색 그대로, 골드 의상은 몸통·다리에 고른 색을 쓰고 고정 장식만 정해진 색을 쓴다 */
export function drawOutfit(ctx: Ctx, x: number, y: number, look: Look = DEFAULT_LOOK) {
  const outfit = outfitById(look.outfit)?.id ?? DEFAULT_LOOK.outfit;
  const body = SHIRT_COLORS[look.shirt] ?? SHIRT_COLORS[DEFAULT_LOOK.shirt];
  const legs = PANTS_COLORS[look.pants] ?? PANTS_COLORS[DEFAULT_LOOK.pants];
  switch (outfit) {
    case 'raincoat':
      // 어깨 덮개와 후드가 있는 긴 우비, 장화 — 몸통·장화는 고른 색, 단추와 어깨선은 고정 색
      R(ctx, x - 4, y - 10, 8, 2, body);
      R(ctx, x - 3, y - 8, 6, 6, body);
      R(ctx, x - 3, y - 9, 6, 1, '#2f3b49');
      R(ctx, x - 1, y - 7, 1, 1, '#e8c06a');
      R(ctx, x - 1, y - 5, 1, 1, '#e8c06a');
      R(ctx, x - 2, y - 2, 4, 2, legs);
      R(ctx, x - 2, y - 2, 4, 1, '#2f3b49');
      return;
    case 'vest':
      // 소매 없는 조끼와 분홍 띠, 팔레트 셔츠 소매
      R(ctx, x - 3, y - 10, 6, 7, body);
      R(ctx, x - 3, y - 7, 6, 1, '#f06292');
      R(ctx, x - 4, y - 9, 1, 3, body);
      R(ctx, x + 3, y - 9, 1, 3, body);
      R(ctx, x - 2, y - 3, 4, 3, legs);
      return;
    case 'uniform':
      // 흰 깃과 단추 두 줄, 어깨 장식이 있는 제복
      R(ctx, x - 3, y - 10, 6, 7, body);
      R(ctx, x - 3, y - 10, 2, 1, '#eceff1');
      R(ctx, x + 1, y - 10, 2, 1, '#eceff1');
      R(ctx, x - 1, y - 8, 1, 1, '#eceff1');
      R(ctx, x - 1, y - 6, 1, 1, '#eceff1');
      R(ctx, x - 3, y - 9, 1, 1, '#d4af37');
      R(ctx, x + 2, y - 9, 1, 1, '#d4af37');
      R(ctx, x - 2, y - 3, 4, 3, legs);
      return;
    case 'coat':
      // 긴 코트와 허리띠, 갈색 장식
      R(ctx, x - 4, y - 10, 8, 8, body);
      R(ctx, x - 4, y - 5, 8, 1, '#5d4037');
      R(ctx, x - 1, y - 9, 1, 3, '#5d4037');
      R(ctx, x - 2, y - 2, 4, 2, legs);
      return;
    case 'hood':
      // 머리를 덮는 두건과 별 장식 — 목 둘레는 고정 색
      R(ctx, x - 3, y - 10, 6, 7, body);
      R(ctx, x - 4, y - 11, 8, 2, '#1c2b45');
      R(ctx, x - 2, y - 9, 1, 1, '#ffd54f');
      R(ctx, x + 1, y - 7, 1, 1, '#ffd54f');
      R(ctx, x - 2, y - 3, 4, 3, legs);
      return;
    default:
      R(ctx, x - 3, y - 10, 6, 7, body);
      R(ctx, x - 2, y - 3, 4, 3, legs);
  }
}

/** 전신 코스튬 — (x, y)는 사람의 발 아래 가운데다. `full`은 머리·몸·팔을 한 번에,
 *  `head`는 `drawHead`와 같은 머리 아래 가운데 좌표에 머리만 그린다. 사람 16×22 캔버스 안에 들어간다 */
export function drawCostume(ctx: Ctx, x: number, y: number, id: string, part: 'full' | 'head') {
  if (id === 'angler-champion') {
    if (part === 'head') {
      R(ctx, x - 3, y - 6, 6, 6, '#ffcc99');
      drawAnglerChampionHat(ctx, x, y + 10);
      return;
    }
    R(ctx, x - 3, y - 16, 6, 6, '#ffcc99');
    drawAnglerChampionHat(ctx, x, y);
    // 카키 포켓 피싱 조끼와 고정 남색 바지
    R(ctx, x - 4, y - 10, 8, 7, '#7d7b4d');
    R(ctx, x - 4, y - 3, 8, 1, '#545231');
    R(ctx, x - 4, y - 10, 2, 1, '#969362');
    R(ctx, x + 2, y - 10, 2, 1, '#969362');
    R(ctx, x - 2, y - 10, 4, 1, '#eceff1');
    R(ctx, x - 1, y - 9, 2, 1, '#eceff1');
    R(ctx, x + 1, y - 8, 2, 1, '#f7fafc');
    R(ctx, x - 3, y - 6, 2, 2, '#545231');
    R(ctx, x + 1, y - 6, 2, 2, '#545231');
    R(ctx, x - 2, y - 2, 4, 2, '#31427a');
    return;
  }
  if (id !== 'snowman') return;
  const p = SNOWMAN_PALETTE;
  if (part === 'head') {
    // 머리만 — 양동이, 숯눈 둘, 옆으로 뻗은 당근 코
    R(ctx, x - 4, y - 6, 8, 6, p.snow);
    R(ctx, x - 4, y - 1, 8, 1, p.shade);
    R(ctx, x + 3, y - 5, 1, 4, p.shade);
    R(ctx, x - 3, y - 10, 6, 3, p.bucket);
    R(ctx, x - 5, y - 7, 10, 1, p.bucket);
    R(ctx, x - 2, y - 4, 1, 1, p.coal);
    R(ctx, x + 1, y - 4, 1, 1, p.coal);
    R(ctx, x + 2, y - 3, 2, 1, p.carrot);
    return;
  }
  // 두 덩이 — 아래 뚱뚱한 12×8 몸, 위 8×6 머리. 세 덩이로 만들지 않는다
  R(ctx, x - 6, y - 8, 12, 8, p.snow);
  R(ctx, x - 5, y - 2, 10, 1, p.shade);
  R(ctx, x - 6, y - 1, 12, 1, p.shade);
  // 나뭇가지 팔과 세 갈래 손
  R(ctx, x - 7, y - 7, 2, 1, p.branch);
  R(ctx, x - 7, y - 8, 1, 1, p.branch);
  R(ctx, x - 7, y - 6, 1, 1, p.branch);
  R(ctx, x + 5, y - 7, 2, 1, p.branch);
  R(ctx, x + 6, y - 8, 1, 1, p.branch);
  R(ctx, x + 6, y - 6, 1, 1, p.branch);
  // 빨간 목도리와 자락
  R(ctx, x - 5, y - 10, 10, 2, p.scarf);
  R(ctx, x + 3, y - 8, 2, 2, p.scarf);
  // 숯 단추 둘
  R(ctx, x, y - 6, 1, 1, p.coal);
  R(ctx, x, y - 3, 1, 1, p.coal);
  // 머리 — 8×6
  R(ctx, x - 4, y - 16, 8, 6, p.snow);
  R(ctx, x - 4, y - 11, 8, 1, p.shade);
  R(ctx, x + 3, y - 15, 1, 4, p.shade);
  // 양동이 — 깃 10×1, 몸 6×3
  R(ctx, x - 3, y - 20, 6, 3, p.bucket);
  R(ctx, x - 5, y - 17, 10, 1, p.bucket);
  // 숯눈 둘과 당근 코
  R(ctx, x - 2, y - 14, 1, 1, p.coal);
  R(ctx, x + 1, y - 14, 1, 1, p.coal);
  R(ctx, x + 2, y - 13, 3, 1, p.carrot);
}

/** 사람 — (x, y)는 발 아래 가운데다. 코스튬을 입었으면 코스튬만 그리고, 아니면 의상이 몸통·다리를,
 *  모자가 없으면 머리카락을 그린다 */
export function drawPerson(ctx: Ctx, x: number, y: number, look: Look = DEFAULT_LOOK) {
  if (look.costume !== null) {
    drawCostume(ctx, x, y, look.costume, 'full');
    return;
  }
  drawHead(ctx, x, y - 10, look);
  drawOutfit(ctx, x, y, look);
}

/** 동력선(5~10단계) 굴뚝 위치(배 스프라이트 48×24 기준, 뱃머리 왼쪽) */
const BOAT_CHIMNEYS: Readonly<Record<number, readonly { col: number; row: number }[]>> = {
  5: [{ col: 25, row: 4 }],
  6: [{ col: 19, row: 2 }, { col: 29, row: 2 }],
  7: [{ col: 22, row: 5 }],
  8: [{ col: 24, row: 6 }],
  9: [{ col: 29, row: 3 }],
  10: [{ col: 29, row: 3 }],
};

function drawChimneySmoke(
  ctx: Ctx,
  left: number,
  top: number,
  tier: number,
  t: number,
  facing: -1 | 1,
  moving: boolean,
): void {
  const chimneys = BOAT_CHIMNEYS[tier];
  if (!chimneys) return;
  const cx = left + 24;
  const speed = moving ? 0.85 : 0.45;
  const driftSign = -facing;
  const driftSpan = moving ? 9 : 3;
  for (const [ci, ch] of chimneys.entries()) {
    const originX = facing === 1 ? cx * 2 - (left + ch.col) : left + ch.col;
    const originY = top + ch.row;
    for (let i = 0; i < 3; i++) {
      const phase = (t * speed + i / 3 + ci * 0.17) % 1;
      const sx = Math.round(originX + driftSign * phase * driftSpan + Math.sin(phase * Math.PI * 2 + i) * 1.2);
      const sy = Math.round(originY - 2 - phase * 11);
      const size = phase < 0.45 ? 2 : 3;
      const alpha = ((1 - phase) * (moving ? 0.5 : 0.34)).toFixed(2);
      R(ctx, sx, sy, size, size, `rgba(226,236,245,${alpha})`);
    }
  }
}

/** 필드의 배 — 그 단계의 필드용 배 그림 위에 사람이 선다. (x, y)는 수면 위 배 가운데이고, 흔들림은 배와 사람이 함께 따른다.
 *  상부(돛·선실) → 사람 → 하부(선체) 순서로 그려 사람은 돛보다 앞에 서고 발은 선체에 가려진다. 배에는 외곽선을 두르지 않는다 */
export function drawBoat(
  ctx: Ctx,
  x: number,
  y: number,
  t: number,
  look: Look = DEFAULT_LOOK,
  tier: number,
  facing: -1 | 1 = -1,
  moving = false,
) {
  const skin = (tier === undefined || tier >= 1) && look.boatSkin && Object.hasOwn(FIELD_BOAT_SKIN_UPPER_SPRITES, look.boatSkin)
    ? look.boatSkin
    : null;
  const l = fieldBoatLayout(tier, x, y, t, skin, -1);
  if (facing === 1) {
    const cx = Math.floor(x);
    ctx.save();
    ctx.translate(cx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-cx, 0);
  }
  drawSprite(ctx, skin ? FIELD_BOAT_SKIN_UPPER_SPRITES[skin] : FIELD_BOAT_UPPER_SPRITES[l.tier], BOAT_PALETTE, 1, l.left, l.top);
  drawPerson(ctx, l.footX, l.footY, look);
  drawSprite(ctx, skin ? FIELD_BOAT_SKIN_LOWER_SPRITES[skin] : FIELD_BOAT_LOWER_SPRITES[l.tier], BOAT_PALETTE, 1, l.left, l.top);
  if (facing === 1) {
    ctx.restore();
  }
  if (!skin && l.tier >= 5 && (t > 0 || moving)) {
    drawChimneySmoke(ctx, l.left, l.top, l.tier, t, facing, moving);
  }
}

/** 머리 위 말풍선 — 최근 채팅 글, 입력 중이면 'typing', 없으면 null */
export type Speech = string | 'typing' | null;

/** 다른 플레이어의 배 — 내 배와 구분되게 반투명으로 그리고, 이름과 드리운 낚싯줄을 함께 그린다 */
export interface OtherShipView {
  x: number; y: number; nick: string; line: boolean; stale: boolean;
  /** 배 단계 — 없으면 1단계 */
  boat?: number;
  /** 길드 이름 — 없거나 비어 있으면 길드 줄을 그리지 않는다 */
  guild?: string | null;
  /** 찌가 떠 있는 자리 — 보낸 사람의 실제 어군 위치. 없으면(이전 클라이언트) 배 옆에 그린다 */
  bob?: { x: number; y: number } | null;
  bubble?: Speech;
  /** 방치 시간 문자열 — 말풍선이 없고 멈춰 있을 때만 받는다 */
  idle?: string | null;
  /** 외형 — 없으면 기본 외형 */
  look?: Look;
}

// 말풍선에 보이는 최대 글자 수 — 넘으면 줄여서 보인다
const BUBBLE_CHARS = 14;

function drawBubble(ctx: Ctx, x: number, y: number, text: string) {
  ctx.font = "bold 8px 'Malgun Gothic', sans-serif";
  const w = Math.ceil(ctx.measureText(text).width) + 8;
  const left = Math.round(x - w / 2);
  R(ctx, left, y - 10, w, 12, 'rgba(242,247,251,0.92)');
  R(ctx, x - 1, y + 2, 3, 2, 'rgba(242,247,251,0.92)');
  ctx.fillStyle = '#0a1526';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y - 1);
}

export function drawOtherShip(ctx: Ctx, o: OtherShipView, t: number) {
  ctx.save();
  ctx.globalAlpha = o.stale ? 0.25 : 0.6;
  const tier = o.boat ?? 1;
  drawBoat(ctx, o.x, o.y, t, o.look, tier);
  if (o.line) {
    // 내 찌(drawFishingGear)와 같은 모양 — 낚싯대 끝에서 어군 위의 찌까지 줄을 긋는다
    const wave = Math.sin(t * 2);
    const l = fieldBoatLayout(tier, o.x, o.y, t, o.look?.boatSkin);
    const bx = o.bob ? o.bob.x : o.x + 16, by = (o.bob ? o.bob.y : o.y + 4) + wave;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const hand = fieldBoatHand(l);
    ctx.moveTo(hand.x, hand.y);
    ctx.lineTo(bx, by - 2);
    ctx.stroke();
    R(ctx, bx - 2, by - 2, 4, 4, '#e53935');
    R(ctx, bx - 2, by - 4, 4, 2, '#fff');
  }
  ctx.restore();
  const plate = nameplateLayout(fieldBoatLayout(tier, o.x, o.y, t, o.look?.boatSkin).nameY, !!o.guild);
  label(ctx, o.nick, o.x, plate.nickY, 'rgba(255,255,255,0.75)', 8);
  if (o.guild && plate.guildY !== null) label(ctx, o.guild, o.x, plate.guildY, UI.guild, 7);
  drawSpeech(ctx, o.x, plate.bubbleY, o.bubble ?? null);
  drawIdle(ctx, o.x, plate.bubbleY, o.idle ?? null);
}

/** 도보 구역 다른 플레이어 — 설원 위 가독성을 위해 발 그림자와 어두운 이름표 알약 배경을 함께 그린다 */
export function drawOtherPerson(ctx: Ctx, o: OtherShipView, t: number) {
  R(ctx, o.x - 4, o.y - 1, 8, 2, 'rgba(11,19,34,0.28)');
  ctx.save();
  ctx.globalAlpha = o.stale ? 0.35 : 0.78;
  drawPerson(ctx, o.x, o.y, o.look);
  if (o.line) {
    const wave = Math.sin(t * 2);
    const bx = o.bob ? o.bob.x : o.x + 16, by = (o.bob ? o.bob.y : o.y + 4) + wave;
    ctx.strokeStyle = 'rgba(11,19,34,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(o.x, o.y - 14);
    ctx.lineTo(bx, by - 2);
    ctx.stroke();
    R(ctx, bx - 2, by - 2, 4, 4, '#e53935');
    R(ctx, bx - 2, by - 4, 4, 2, '#fff');
  }
  ctx.restore();
  ctx.font = "bold 8px 'Malgun Gothic', sans-serif";
  const pillW = Math.ceil(ctx.measureText(o.nick).width) + 8;
  const pillX = Math.round(o.x - pillW / 2);
  R(ctx, pillX, o.y - 31, pillW, 10, o.stale ? 'rgba(11,19,34,0.55)' : 'rgba(11,19,34,0.78)');
  ctx.fillStyle = o.stale ? 'rgba(242,247,251,0.7)' : '#f2f7fb';
  ctx.textAlign = 'center';
  ctx.fillText(o.nick, o.x, o.y - 23);
  if (o.idle && !o.bubble) R(ctx, pillX + pillW - 3, o.y - 31, 2, 2, '#ffd54f');
  drawSpeech(ctx, o.x, o.y - 35, o.bubble ?? null);
  drawIdle(ctx, o.x, o.y - 35, o.idle ?? null);
}

/** 말풍선 — (x, y)는 꼬리 바로 위다. 입력 중이면 "…", 긴 글은 줄여서 보인다 */
export function drawSpeech(ctx: Ctx, x: number, y: number, speech: Speech) {
  if (speech === null) return;
  const chars = [...(speech === 'typing' ? '…' : speech)];
  drawBubble(ctx, x, y, chars.length > BUBBLE_CHARS ? `${chars.slice(0, BUBBLE_CHARS).join('')}…` : chars.join(''));
}

/** 방치 시간 — 말풍선이 뜨는 자리(x, y)에 픽셀 서체 보조색 작은 글자로 그린다. 없으면 그리지 않는다 */
export function drawIdle(ctx: Ctx, x: number, y: number, text: string | null) {
  if (text === null) return;
  ctx.font = "7px 'Silkscreen', 'Courier New', monospace";
  ctx.textAlign = 'center';
  ctx.fillStyle = UI.shadow;
  ctx.fillText(text, x + 1, y + 1);
  ctx.fillStyle = UI.dim;
  ctx.fillText(text, x, y);
}
