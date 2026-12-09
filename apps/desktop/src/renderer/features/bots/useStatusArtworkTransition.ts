import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { TeammateStatus } from '@cindy/maker-shared/teammate-status';

import { HIDDEN_ANIMATION_ATTR, isWindowHidden } from '@/lib/hiddenAnimationGate';

const appHiddenListeners = new Set<() => void>();
let appHiddenObserver: MutationObserver | null = null;

function readAppHidden(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.hasAttribute(HIDDEN_ANIMATION_ATTR) || isWindowHidden();
}

function subscribeAppHidden(listener: () => void): () => void {
  appHiddenListeners.add(listener);
  if (!appHiddenObserver && typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
    appHiddenObserver = new MutationObserver(() => {
      appHiddenListeners.forEach((notify) => notify());
    });
    appHiddenObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [HIDDEN_ANIMATION_ATTR],
    });
  }
  return () => {
    appHiddenListeners.delete(listener);
    if (appHiddenListeners.size === 0 && appHiddenObserver) {
      appHiddenObserver.disconnect();
      appHiddenObserver = null;
    }
  };
}

export function useAppHidden(): boolean {
  return useSyncExternalStore(subscribeAppHidden, readAppHidden, () => false);
}

export interface StatusArtworkLayer {
  src: string;
  current: boolean;
  entering: boolean;
}

export interface UseStatusArtworkTransitionResult {
  layers: StatusArtworkLayer[];
  enteringLoaded: boolean;
  markEnteringLoaded: () => void;
  enteringLayerRef: React.RefObject<HTMLImageElement | null>;
  rootRef: React.RefObject<HTMLSpanElement | null>;
  popping: boolean;
}

export function useStatusArtworkTransition(
  statusArtwork: string | null,
  status: TeammateStatus | undefined,
  still: boolean,
  allowDonePop = true,
  failedUrls: readonly string[] = [],
): UseStatusArtworkTransitionResult {
  const [shown, setShown] = useState<string | null>(statusArtwork);
  const [entering, setEntering] = useState<string | null>(null);
  const [enteringLoaded, setEnteringLoaded] = useState(false);
  const [popping, setPopping] = useState(false);

  const [previousRequested, setPreviousRequested] = useState<string | null>(statusArtwork);
  const [previousStill, setPreviousStill] = useState<boolean>(still);
  const shownFailed = shown !== null && failedUrls.includes(shown);

  if (previousStill !== still) {
    setPreviousStill(still);
    setPreviousRequested(statusArtwork);
    setShown(statusArtwork);
    setEntering(null);
    setEnteringLoaded(false);
    setPopping(false);
  } else if (previousRequested !== statusArtwork) {
    const previous = previousRequested;
    setPreviousRequested(statusArtwork);
    setEnteringLoaded(false);
    if (!statusArtwork) {
      setShown(null);
      setEntering(null);
      setPopping(false);
    } else if (previous === null || still || shownFailed) {
      setShown(statusArtwork);
      setEntering(null);
      setPopping(false);
    } else if (statusArtwork !== shown) {
      setEntering(statusArtwork);
      setPopping(allowDonePop && status === 'done');
    } else {
      setEntering(null);
      if (!allowDonePop || status !== 'done') setPopping(false);
    }
  } else if (shownFailed) {
    setShown(statusArtwork);
    setEntering(null);
    setEnteringLoaded(false);
    setPopping(false);
  }

  const enteringLayerRef = useRef<HTMLImageElement | null>(null);
  useLayoutEffect(() => {
    const node = enteringLayerRef.current;
    if (!entering || enteringLoaded || !node) return;
    if (node.complete && node.naturalWidth > 0) {
      setEnteringLoaded(true);
    }
  }, [entering, enteringLoaded]);

  useEffect(() => {
    const node = enteringLayerRef.current;
    if (!entering || !enteringLoaded || !node) return;
    const settle = () => {
      setShown(entering);
      setEntering(null);
      setEnteringLoaded(false);
    };
    node.addEventListener('animationend', settle);
    return () => node.removeEventListener('animationend', settle);
  }, [entering, enteringLoaded]);

  const rootRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const node = rootRef.current;
    if (!popping || !node) return;
    const settle = (event: AnimationEvent) => {
      if (event.target === node) setPopping(false);
    };
    node.addEventListener('animationend', settle);
    return () => node.removeEventListener('animationend', settle);
  }, [popping]);

  const layers: StatusArtworkLayer[] = [];
  if (shown) layers.push({ src: shown, current: !entering, entering: false });
  if (entering) layers.push({ src: entering, current: true, entering: true });

  return {
    layers,
    enteringLoaded,
    markEnteringLoaded: () => setEnteringLoaded(true),
    enteringLayerRef,
    rootRef,
    popping,
  };
}
