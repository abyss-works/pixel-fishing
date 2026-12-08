import { DEV_AUDIT_FISH } from '../../../features/devtools/model/catalogs';
import { cx } from '../../ui/cx';
import { fmtGold } from '../../ui/format';
import Frame from '../../ui/Frame';
import PageTitle from '../../ui/PageTitle';
import { RewardChipList } from '../../ui/RewardChip';
import type { RewardSpec } from '../../ui/RewardChip';
import Subheading from '../../ui/Subheading';
import FishSprite from '../../ui/fish/FishSprite';
import { DIM_CARD, RARITY_CARD, RarityDot } from '../../ui/fish/RarityTag';

const MIXED_REWARDS: readonly RewardSpec[] = [
  { kind: 'gold', amount: 50_000 },
  { kind: 'fame', amount: 1_200 },
  { kind: 'item', id: 'luck-small', qty: 3 },
  { kind: 'item', id: 'energy-common', qty: 2, onClick: () => {} },
  { kind: 'hat', id: 'cap-red' },
  { kind: 'hat', id: 'event-hat-angler-champion' },
  { kind: 'outfit', id: 'raincoat' },
  { kind: 'costume', id: 'angler-champion' },
  { kind: 'boatSkin', id: 'angler-raft' },
  { kind: 'photo' },
  { kind: 'hat', id: '__retired-slug-sentinel__' },
  { kind: 'item', id: '__retired-slug-sentinel__', qty: 2 },
];

const AUDIT_FISH = [
  { fish: DEV_AUDIT_FISH[0], discovered: true, count: 12 },
  { fish: DEV_AUDIT_FISH[1], discovered: true, count: 4 },
  { fish: DEV_AUDIT_FISH[2], discovered: false, count: 0 },
] as const;

/** 헤드리스 Chrome CDP 레이아웃 실측 전용 격리 픽스처 */
export default function LayoutAuditFixture() {
  return (
    <main
      data-layout-audit-ready="true"
      className="min-h-screen w-full bg-bg text-text p-3 box-border space-y-4"
    >
      <PageTitle>레이아웃 실측 픽스처</PageTitle>

      <section data-audit-section="rewards" className="space-y-2">
        <Subheading>혼합 보상 칩 목록</Subheading>
        <Frame className="p-2.5 bg-surface">
          <RewardChipList items={MIXED_REWARDS} />
        </Frame>
      </section>

      <section data-audit-section="fish-cards" className="space-y-2">
        <Subheading>어종 발견 및 미발견 카드</Subheading>
        <div data-audit-fish-grid className="grid grid-cols-3 gap-2">
          {AUDIT_FISH.map(({ fish, discovered, count }) => (
            <div
              key={fish.id}
              data-audit-fish-card={discovered ? 'discovered' : 'undiscovered'}
              data-rarity={fish.rarity}
              className={cx(
                RARITY_CARD,
                'p-2 text-sm text-center min-w-0',
                !discovered && DIM_CARD,
              )}
            >
              <FishSprite
                fish={fish}
                preset="icon"
                form="normal"
                discovered={discovered}
                ariaLabel={discovered ? fish.name : '미확인 어종'}
                className="block mx-auto mb-1 max-w-full"
              />
              {discovered ? (
                <>
                  <b className="block truncate">{fish.name}</b>
                  <span className="pf-accent block truncate">{fmtGold(fish.price)}</span>
                  <span className="text-text-dim text-xs block truncate">
                    {count}마리 잡음
                  </span>
                </>
              ) : (
                <>
                  <b className="block truncate">???</b>
                  <span className="text-text-dim text-xs inline-flex items-center justify-center gap-1">
                    <RarityDot rarity={fish.rarity} />
                    미확인
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
