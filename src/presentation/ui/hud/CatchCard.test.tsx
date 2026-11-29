/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FISH, RARITY, RARITY_ORDER, formName, priceOf } from '../../../game/rules/logic';
import { fmtGold, fmtSize } from '../format';
import CatchCard from './CatchCard';

const fish = FISH[0];
const info = (over: Partial<{ form: 'normal' | 'variant'; size: number; percentile: number; isBig: boolean; isNew: boolean }> = {}) =>
  ({ size: 30, form: 'normal' as const, percentile: 3, isBig: false, isNew: false, ...over });

describe('획득 카드', () => {
  afterEach(cleanup);

  it('고정 크기(340×160)·좌측 어종 액자·우측 등급·이름·빈 변이 자리·크기/판매가 2종만 표시한다', () => {
    const { container } = render(<CatchCard fish={fish} info={info()} />);
    const card = container.firstElementChild as HTMLElement;
    expect(card).toHaveAttribute('data-rarity', fish.rarity);
    expect(card.className).toContain('w-[340px]');
    expect(card.className).toContain('max-w-full');
    expect(card.className).toContain('h-[160px]');

    const canvas = container.querySelector('canvas')!;
    expect(canvas).toHaveAttribute('width', '160');
    expect(canvas).toHaveAttribute('height', '90');

    expect(card).toHaveTextContent(RARITY[fish.rarity].name);
    expect(card).toHaveTextContent(fish.name);
    // 비돌연변이에서도 로어 1줄 고정 높이를 빈 자리로 유지한다
    expect(container.querySelector('[data-catch-variant]')).toBeNull();
    const slot = container.querySelector('[data-catch-variant-slot]') as HTMLElement;
    expect(slot).not.toBeNull();
    expect(slot.className).toContain('h-[18px]');

    // 수치 2종(크기, 판매가)만 표시하고 명성·판정·수동/방치·월척 문구는 제외한다
    const metrics = container.querySelector('[data-catch-metrics]')!;
    expect([...metrics.children].map(el => el.textContent)).toEqual([
      '크기', fmtSize(30), '판매가', fmtGold(priceOf(fish, 'normal')),
    ]);
    expect(card.textContent).not.toMatch(/명성|GOOD|PERFECT|수동|방치|월척|돌연변이|[·★]/);
    expect(screen.queryByText('NEW')).not.toBeInTheDocument();
  });

  it('우상단 배지는 왕관 → 돌연변이 → NEW 순서로 우측 정렬된다', () => {
    const { container } = render(<CatchCard fish={fish} info={info({ isBig: true, form: 'variant', isNew: true })} />);
    const badges = container.querySelector('[data-catch-badges]')!;
    expect(badges.className).toContain('justify-end');
    expect([...badges.children].map(el => el.getAttribute('data-catch-badge'))).toEqual([
      'record', 'variant', 'new',
    ]);
    const newBadge = screen.getByText('NEW');
    expect(newBadge).toHaveClass('bg-gold');
    expect(newBadge.className).not.toMatch(/rotate|rounded/);
    expect(container.firstElementChild!.textContent).not.toMatch(/월척 상위|돌연변이/);
  });

  it('돌연변이여도 액자 겉 테두리는 어종 등급색을 유지하고 자홍 반짝이 배지·로어체 1줄·잔광 이펙트를 표시한다', () => {
    const borderClassByRarity = {
      common: 'border-common',
      rare: 'border-rare',
      epic: 'border-epic',
      legendary: 'border-legend',
    } as const;
    for (const rarity of RARITY_ORDER) {
      const targetFish = FISH.find(f => f.rarity === rarity)!;
      const { container } = render(<CatchCard fish={targetFish} info={info({ form: 'variant' })} fxIntensity="large" />);
      const portrait = container.querySelector('[data-catch-portrait]')!;
      expect(portrait.className).toContain(borderClassByRarity[rarity]);
      expect(portrait.className).not.toContain('border-mutation');

      const variantTitle = screen.getByText(formName(targetFish, 'variant'));
      expect(variantTitle).toHaveClass('text-mutation');
      const variantLine = container.querySelector('[data-catch-variant]');
      expect(variantLine).not.toBeNull();
      expect(variantLine).toHaveClass('text-text-dim');
      expect(variantLine).not.toHaveClass('text-mutation');
      expect(variantLine!.textContent?.trim().length).toBeGreaterThan(0);
      expect(container.querySelector('[data-catch-variant-slot]')).toBeNull();
      expect(container.querySelector('[data-catch-fx]')!.children.length).toBeGreaterThanOrEqual(8);
      expect(container.firstElementChild!.textContent).not.toContain('돌연변이');
      cleanup();
    }
  });

  it('긴 어종명은 1줄 말줄임으로 잘려 카드 높이와 폭을 늘리지 않는다', () => {
    const longFish = { ...fish, name: '아주긴어종이름테스트열두글자이상' };
    const { container } = render(<CatchCard fish={longFish} info={info()} />);
    const nameEl = container.querySelector('[data-catch-name]')!;
    expect(nameEl.className).toContain('truncate');
    expect(nameEl.className).toContain('h-[28px]');
  });

  it('이펙트 층은 카드의 쌓임 맥락 밖에서 카드와 형제로 놓여 채팅과 헤더 위 이펙트 층 토큰을 쓴다', () => {
    const { container } = render(<CatchCard fish={FISH.find(f => RARITY[f.rarity].sparks > 0)!} info={info()} />);
    const fx = container.querySelector('[data-catch-fx]')!;
    expect(fx.className).toContain('z-(--z-catch-fx)');
    expect(fx.closest('[class*="z-(--z-stage-card)"]')).toBeNull();
    expect(fx.closest('.animate-catch-pop')).toBeNull();
    expect(fx.parentElement).toBe(container.querySelector('.animate-catch-pop')!.parentElement);
  });

  it('일반·희귀와 일반/희귀 돌연변이는 모서리 브래킷과 액자 발광을 두지 않고, 영웅·전설만 모서리·액자 발광 연출을 표시한다', () => {
    const commonFish = FISH.find(f => f.rarity === 'common')!;
    const rareFish = FISH.find(f => f.rarity === 'rare')!;
    const epicFish = FISH.find(f => f.rarity === 'epic')!;
    const legendaryFish = FISH.find(f => f.rarity === 'legendary')!;

    for (const [targetFish, form] of [
      [commonFish, 'normal'],
      [rareFish, 'normal'],
      [commonFish, 'variant'],
      [rareFish, 'variant'],
    ] as const) {
      const { container } = render(<CatchCard fish={targetFish} info={info({ form })} fxIntensity="large" />);
      expect(container.querySelectorAll('[data-catch-corner]')).toHaveLength(0);
      expect(container.querySelector('[data-portrait-glow]')).toBeNull();
      expect(container.querySelector('.animate-fx-orbit')).toBeNull();
      expect(container.querySelector('.animate-fx-spark')).toBeNull();
      if (form === 'variant') {
        expect(container.querySelectorAll('.animate-fx-wisp')).toHaveLength(8);
        expect(container.querySelector('.animate-mutated-shimmer')).not.toBeNull();
        expect(container.querySelector('[data-catch-variant]')).not.toBeNull();
      }
      cleanup();
    }

    for (const targetFish of [epicFish, legendaryFish]) {
      const { container } = render(<CatchCard fish={targetFish} info={info({ form: 'normal' })} fxIntensity="largest" />);
      const fx = container.querySelector('[data-catch-fx]')!;
      expect(fx.querySelectorAll('[data-catch-corner]')).toHaveLength(4);
      expect(container.querySelector('[data-portrait-glow]')).not.toBeNull();
      expect(container.querySelector('.animate-fx-orbit')).toBeNull();
      expect(container.querySelector('.animate-fx-spark')).toBeNull();
      cleanup();
    }
  });

  it('영웅은 모서리·액자 발광만, 전설은 외곽 맥동 발광(animate-glow-legend)과 내부 빛줄기(.catch-card-sweep)까지 표시한다', () => {
    const legendaryFish = FISH.find(f => f.rarity === 'legendary')!;
    const epicFish = FISH.find(f => f.rarity === 'epic')!;
    const rareFish = FISH.find(f => f.rarity === 'rare')!;

    const legRender = render(<CatchCard fish={legendaryFish} info={info({ form: 'normal' })} fxIntensity="largest" />);
    const glowWrapper = legRender.container.querySelector('.animate-glow-legend') as HTMLElement | null;
    expect(glowWrapper).not.toBeNull();
    // pf-notch 클리핑 바깥 래퍼에 걸리고, 그 안에 HudPanel과 sweep 오버레이가 놓인다
    expect(glowWrapper!.className).not.toContain('pf-notch');
    expect(glowWrapper!.querySelector('.catch-card-sweep')).not.toBeNull();
    expect(legRender.container.querySelectorAll('[data-catch-corner]')).toHaveLength(4);
    expect(legRender.container.querySelector('[data-portrait-glow]')).not.toBeNull();
    expect(legRender.container.querySelector('.animate-mutated-shimmer')).toBeNull();
    cleanup();

    for (const [targetFish, form] of [
      [epicFish, 'normal'],
      [epicFish, 'variant'],
      [rareFish, 'variant'],
    ] as const) {
      const { container } = render(<CatchCard fish={targetFish} info={info({ form })} fxIntensity="large" />);
      expect(container.querySelector('.animate-glow-legend')).toBeNull();
      expect(container.querySelector('.catch-card-sweep')).toBeNull();
      if (targetFish === epicFish) {
        expect(container.querySelectorAll('[data-catch-corner]')).toHaveLength(4);
        expect(container.querySelector('[data-portrait-glow]')).not.toBeNull();
      }
      if (form === 'variant') {
        expect(container.querySelector('.animate-mutated-shimmer')).not.toBeNull();
        expect(container.querySelectorAll('.animate-fx-wisp')).toHaveLength(8);
      }
      cleanup();
    }
  });

  it('지시가 없거나 작게 강도면 전설과 돌연변이도 등장 움직임 외의 효과 레이어를 그리지 않는다', () => {
    const legendaryFish = FISH.find(f => f.rarity === 'legendary')!;
    for (const fxIntensity of [null, 'small'] as const) {
      const { container } = render(<CatchCard fish={legendaryFish} info={info({ form: 'variant' })} fxIntensity={fxIntensity} />);
      expect(container.querySelector('[data-catch-corner]')).toBeNull();
      expect(container.querySelector('[data-portrait-glow]')).toBeNull();
      expect(container.querySelector('.animate-glow-legend')).toBeNull();
      expect(container.querySelector('.catch-card-sweep')).toBeNull();
      expect(container.querySelector('.animate-fx-wisp')).toBeNull();
      expect(container.querySelector('.animate-mutated-shimmer')).toBeNull();
      cleanup();
    }
  });

  it('등장 애니메이션 catch-pop은 scale 팝이 아니라 좌측 슬라이드 인(translate -24px → 0, 나타남 가감속)이다', () => {
    const css = readFileSync('src/index.css', 'utf-8');
    expect(css).toMatch(/--animate-catch-pop:\s*catch-pop\s+var\(--duration-base\)\s+var\(--ease-enter\),\s*catch-pop-shift\s+var\(--duration-base\)\s+var\(--ease-enter\);/);
    expect(css).toMatch(/@keyframes catch-pop\s*\{\s*from\s*\{\s*opacity:\s*0;\s*\}\s*to\s*\{\s*opacity:\s*1;\s*\}\s*\}/);
    expect(css).toMatch(/@keyframes catch-pop-shift\s*\{\s*from\s*\{\s*translate:\s*-24px 0;\s*\}\s*to\s*\{\s*translate:\s*0 0;\s*\}\s*\}/);
    expect(css).toContain('--animate-glow-legend:');
    expect(css).toContain('.catch-card-sweep');
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });
});
