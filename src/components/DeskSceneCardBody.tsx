import React, { useEffect, useState } from 'react';
import { getEffectiveScenes } from '../lib/improvised';
import { isSceneVisitedInLive } from '../lib/solo';
import { playTactileClick } from '../lib/sound';
import type {
  DeskCardRecord,
  DeskLinkOpenMode,
  TableNote,
} from '../storage/types';
import { useCampaignStore } from '../store/campaignStore';
import { Center } from './Center';
import {
  DeskCardHeaderActions,
  DeskCardMenuItem,
  DeskCardPickerButton,
  deskPopoverListStyle,
  deskPopoverOptionStyle,
  useDeskCardPopoverList,
  useDeskCardTitle,
  useDeskCardWidth,
} from './DeskCardShell';

// The ▾ scene picker joins the title row from this card width up, as on the
// Sheet card. Narrower cards get "Change scene…" in ⋯ so the name stays readable.
const SCENE_PICKER_ROW_MIN_WIDTH = 440;

export interface DeskSceneCardBodyProps {
  card: DeskCardRecord;
  linkOpenMode: DeskLinkOpenMode;
  onUpdateCard: (
    cardId: string,
    patch: Partial<
      Pick<DeskCardRecord, 'title' | 'targetId' | 'followCurrentScene' | 'pageNumber'>
    >
  ) => void;
  onSpawnSceneCard: (sceneId: string, nearCard: DeskCardRecord) => void;
  onSpawnSheetCard: (entityId: string, nearCard: DeskCardRecord) => void;
  onSpawnPageCard: (printedPage: number, nearCard: DeskCardRecord) => void;
  onOpenPdfInPlace: (printedPage?: number) => void;
  onOpenEntityInspector: (entityId: string) => void;
  onEditNote?: (note: TableNote) => void;
  onOpenMapLibrary?: () => void;
}

export const DeskSceneCardBody: React.FC<DeskSceneCardBodyProps> = ({
  card,
  linkOpenMode,
  onUpdateCard,
  onSpawnSceneCard,
  onSpawnSheetCard,
  onSpawnPageCard,
  onOpenPdfInPlace,
  onOpenEntityInspector,
  onEditNote,
  onOpenMapLibrary,
}) => {
  const { merged, live, goToScene } = useCampaignStore();
  const effectiveScenes = getEffectiveScenes(merged.scenes, live);
  const visited = live?.visited ?? {};
  const soloMask = Boolean(live?.ui?.soloMask);
  const globalCurrentScene =
    effectiveScenes.find((s) => s.id === live?.currentSceneId) ??
    effectiveScenes[0] ??
    null;

  const isFollowing = Boolean(card.followCurrentScene);
  const resolvedScene = isFollowing
    ? globalCurrentScene
    : effectiveScenes.find((s) => s.id === card.targetId) ?? null;

  const isPinnedMasked =
    soloMask &&
    !isFollowing &&
    Boolean(resolvedScene) &&
    !isSceneVisitedInLive(resolvedScene?.id, visited, live?.currentSceneId);

  const selectableScenes = soloMask
    ? effectiveScenes.filter((s) =>
        isSceneVisitedInLive(s.id, visited, live?.currentSceneId)
      )
    : effectiveScenes;

  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerList = useDeskCardPopoverList({
    open: pickerOpen,
    cardId: card.id,
    cardWidth: card.width,
    onClose: () => setPickerOpen(false),
  });
  const deskWidth = useDeskCardWidth();
  const pickerInRow = deskWidth == null || deskWidth >= SCENE_PICKER_ROW_MIN_WIDTH;
  const canPick = !isFollowing && (selectableScenes.length > 0 || isPinnedMasked);

  useEffect(() => {
    if (isFollowing && pickerOpen) {
      setPickerOpen(false);
    }
  }, [isFollowing, pickerOpen]);

  // The scene's code and name show once, in the card's own title row.
  useDeskCardTitle(
    isPinnedMasked
      ? '??? · Unvisited Scene'
      : resolvedScene
        ? `${resolvedScene.code} · ${resolvedScene.title}`
        : null
  );

  const handleToggleFollow = () => {
    if (isFollowing) {
      const pinScene = globalCurrentScene;
      onUpdateCard(card.id, {
        followCurrentScene: false,
        targetId: pinScene?.id ?? null,
        title: pinScene ? `${pinScene.code} · ${pinScene.title}` : card.title,
      });
    } else {
      onUpdateCard(card.id, {
        followCurrentScene: true,
        targetId: null,
        title: globalCurrentScene
          ? `${globalCurrentScene.code} · ${globalCurrentScene.title}`
          : 'Current Scene',
      });
    }
  };

  const handleSelectPinnedScene = (nextSceneId: string) => {
    const nextScene = effectiveScenes.find((s) => s.id === nextSceneId);
    if (!nextScene) return;
    onUpdateCard(card.id, {
      followCurrentScene: false,
      targetId: nextScene.id,
      title: `${nextScene.code} · ${nextScene.title}`,
    });
  };

  const handleSceneLink = (targetSceneId: string) => {
    if (linkOpenMode === 'new-card') {
      onSpawnSceneCard(targetSceneId, card);
      return;
    }
    if (isFollowing) {
      goToScene(targetSceneId);
    } else {
      handleSelectPinnedScene(targetSceneId);
    }
  };

  const handleEntityLink = (entityId: string) => {
    if (linkOpenMode === 'new-card') {
      onSpawnSheetCard(entityId, card);
      return;
    }
    onOpenEntityInspector(entityId);
  };

  const handlePdfLink = (printedPage?: number) => {
    if (linkOpenMode === 'new-card') {
      onSpawnPageCard(printedPage ?? resolvedScene?.page ?? 1, card);
      return;
    }
    onOpenPdfInPlace(printedPage);
  };

  return (
    <div
      data-testid={`desk-scene-card-body-${card.id}`}
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        position: 'relative',
      }}
    >
      {/* Title-row controls: Follow toggle and, when pinned, the ▾ scene picker */}
      <DeskCardHeaderActions>
        <button
          type="button"
          data-testid={`desk-scene-follow-toggle-${card.id}`}
          aria-pressed={isFollowing}
          aria-label={isFollowing ? 'Following current scene' : 'Follow current scene'}
          onClick={() => {
            playTactileClick();
            handleToggleFollow();
          }}
          style={{
            height: '44px',
            minWidth: '44px',
            padding: '0 12px',
            borderRadius: '8px',
            border: isFollowing ? '1px solid var(--tealLine)' : '1px solid var(--line)',
            background: isFollowing ? 'var(--tealBg)' : 'var(--p3)',
            color: isFollowing ? 'var(--teal)' : 'var(--muted)',
            fontSize: '13px',
            fontWeight: 700,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          Follow
        </button>
        {canPick &&
          (pickerInRow ? (
            <div
              ref={pickerList.triggerRef}
              style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}
            >
              <DeskCardPickerButton
                open={pickerOpen}
                testId={`desk-scene-picker-btn-${card.id}`}
                label="Pinned scene"
                onToggle={() => {
                  playTactileClick();
                  setPickerOpen((v) => !v);
                }}
              />
            </div>
          ) : (
            <DeskCardMenuItem
              testId={`desk-scene-picker-btn-${card.id}`}
              onSelect={() => {
                playTactileClick();
                setPickerOpen(true);
              }}
            >
              Change scene…
            </DeskCardMenuItem>
          ))}
      </DeskCardHeaderActions>

      {canPick && pickerOpen && pickerList.ready && pickerList.wrap(
        <div
          ref={pickerList.listRef}
          data-testid={`desk-scene-picker-menu-${card.id}`}
          role="listbox"
          aria-label="Pinned scene options"
          style={{ ...deskPopoverListStyle, ...pickerList.positionStyle }}
        >
          {isPinnedMasked && resolvedScene && (
            <button
              type="button"
              role="option"
              aria-selected={true}
              disabled
              style={{
                ...deskPopoverOptionStyle(false),
                border: '1px solid var(--violetLine)',
                background: 'var(--violetBg)',
                color: 'var(--violet)',
                cursor: 'default',
              }}
            >
              <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', flexShrink: 0 }}>???</span>
              <span
                style={{
                  fontSize: '13px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Unvisited Scene
              </span>
            </button>
          )}
          {selectableScenes.map((scene) => {
            const isSelected = resolvedScene?.id === scene.id;
            return (
              <button
                key={scene.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-testid={`desk-scene-picker-option-${card.id}-${scene.id}`}
                onClick={() => {
                  playTactileClick();
                  handleSelectPinnedScene(scene.id);
                  setPickerOpen(false);
                }}
                style={deskPopoverOptionStyle(isSelected)}
              >
                <span
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: '12px',
                    color: isSelected ? 'var(--accent)' : 'var(--muted)',
                    flexShrink: 0,
                  }}
                >
                  {scene.code}
                </span>
                <span
                  style={{
                    fontSize: '13px',
                    fontWeight: isSelected ? 700 : 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {scene.title}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Embedded Center Scene Stage: flat, no box inside the card (look B) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          background: 'var(--panel)',
        }}
      >
        {isPinnedMasked && resolvedScene ? (
          <div
            data-testid={`desk-scene-masked-${card.id}`}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '20px',
              textAlign: 'center',
              color: 'var(--muted)',
              background:
                'repeating-linear-gradient(135deg, var(--panel) 0 10px, var(--stripe) 10px 20px)',
            }}
          >
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--violet)' }}>
              Unvisited Scene (Solo Mask)
            </div>
            <div style={{ fontSize: '13px' }}>
              Visit this scene to reveal its contents.
            </div>
            <button
              type="button"
              data-testid={`desk-scene-visit-reveal-${card.id}`}
              onClick={() => {
                goToScene(resolvedScene.id);
                onUpdateCard(card.id, {
                  title: `${resolvedScene.code} · ${resolvedScene.title}`,
                });
              }}
              style={{
                height: '44px',
                padding: '0 14px',
                borderRadius: '8px',
                border: '1px solid var(--violetLine)',
                background: 'var(--violetBg)',
                color: 'var(--violet)',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Visit &amp; Reveal
            </button>
          </div>
        ) : resolvedScene ? (
          <Center
            mapMode="off"
            embeddedInDesk
            sceneId={resolvedScene.id}
            onSelectScene={handleSceneLink}
            onOpenPdf={handlePdfLink}
            onEditNote={onEditNote}
            onOpenEntityInspector={handleEntityLink}
            onOpenMapLibrary={onOpenMapLibrary}
          />
        ) : (
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              color: 'var(--muted)',
              fontSize: '13px',
            }}
          >
            No scene loaded.
          </div>
        )}
      </div>
    </div>
  );
};
