"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type TransitionEvent } from "react";

const LANDSCAPES = [
  {
    src: "/banners/landscapes/hai-van-lang-co.webp?v=20261119-144106-webp",
    width: 3840,
    height: 960,
  },
  {
    src: "/banners/landscapes/mu-cang-chai.webp?v=20261119-142711-webp",
    width: 3840,
    height: 960,
  },
  {
    src: "/banners/landscapes/ha-giang-ma-pi-leng.webp?v=20261119-142916-webp",
    width: 3840,
    height: 960,
  },
  {
    src: "/banners/landscapes/ban-gioc-cao-bang.webp?v=20261119-143113-webp",
    width: 3840,
    height: 960,
  },
  {
    src: "/banners/landscapes/ha-long-bay.webp?v=20261119-144355-webp",
    width: 3840,
    height: 960,
  },
] as const;

const LOOPED_LANDSCAPES = [...LANDSCAPES, LANDSCAPES[0]];

export function TrainWindowScenes() {
  const [sceneIndex, setSceneIndex] = useState(0);
  const [transitionEnabled, setTransitionEnabled] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(true);
  const [loadedScenes, setLoadedScenes] = useState<ReadonlySet<number>>(() => new Set());
  const [failedScenes, setFailedScenes] = useState<ReadonlySet<number>>(() => new Set());
  const readyScenes = useRef(new Set<number>());
  const resetFrame = useRef<number | null>(null);
  const loopIndex = LANDSCAPES.length;
  // The duplicate first slide is useful only when the original can receive the loop reset.
  const nextScene = sceneIndex === loopIndex ? undefined : LOOPED_LANDSCAPES
    .map((_, index) => (sceneIndex + index + 1) % LOOPED_LANDSCAPES.length)
    .find((index) => index !== sceneIndex && !failedScenes.has(index) &&
      (index !== loopIndex || (sceneIndex !== 0 && loadedScenes.has(0))));
  const currentSettled = loadedScenes.has(sceneIndex) || failedScenes.has(sceneIndex);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => {
      setReducedMotion(preference.matches);
      if (preference.matches) setSceneIndex(0);
    };

    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => {
      preference.removeEventListener("change", updatePreference);
      if (resetFrame.current !== null) window.cancelAnimationFrame(resetFrame.current);
    };
  }, []);

  useEffect(() => {
    if (reducedMotion || nextScene === undefined) return;

    const timer = window.setInterval(() => {
      if (!readyScenes.current.has(nextScene)) return;
      if (nextScene !== sceneIndex + 1 || !readyScenes.current.has(sceneIndex)) {
        setTransitionEnabled(false);
        resetFrame.current = window.requestAnimationFrame(() => {
          resetFrame.current = window.requestAnimationFrame(() => {
            resetFrame.current = null;
            setTransitionEnabled(true);
          });
        });
      }
      setSceneIndex(nextScene === loopIndex && nextScene !== sceneIndex + 1 ? 0 : nextScene);
    }, 5000);

    return () => window.clearInterval(timer);
  }, [reducedMotion, nextScene, sceneIndex, loopIndex]);

  function handleSceneLoad(index: number) {
    if (readyScenes.current.has(index)) return;
    readyScenes.current.add(index);
    setLoadedScenes(new Set(readyScenes.current));
  }

  function handleTransitionEnd(event: TransitionEvent<HTMLDivElement>) {
    if (
      event.target !== event.currentTarget ||
      event.propertyName !== "transform" ||
      sceneIndex !== LANDSCAPES.length
    ) {
      return;
    }

    setTransitionEnabled(false);
    setSceneIndex(0);
    resetFrame.current = window.requestAnimationFrame(() => {
      resetFrame.current = window.requestAnimationFrame(() => {
        resetFrame.current = null;
        setTransitionEnabled(true);
      });
    });
  }

  return (
    <div aria-hidden="true" className="tour-home-scenes">
      <div
        className={`tour-home-scene-track${transitionEnabled ? "" : " tour-home-scene-track-reset"}`}
        onTransitionEnd={handleTransitionEnd}
        style={{ transform: `translateX(-${(sceneIndex * 100) / LOOPED_LANDSCAPES.length}%)` }}
      >
        {LOOPED_LANDSCAPES.map((scene, index) => (
          <div className="tour-home-scene-slide" key={`${scene.src}-${index}`}>
            {!failedScenes.has(index) && (index === 0 || loadedScenes.has(index) ||
              (!reducedMotion && index === nextScene && currentSettled)) && <Image
              alt=""
              className="tour-home-landscape-image"
              data-loading-image={index === 0 ? "" : undefined}
              height={scene.height}
              loading="eager"
              onLoad={() => handleSceneLoad(index)}
              onError={() => {
                if (readyScenes.current.delete(index)) setLoadedScenes(new Set(readyScenes.current));
                setFailedScenes((current) => new Set([...current, index]));
              }}
              fetchPriority={index === 0 ? "high" : "low"}
              quality={90}
              sizes="(min-width: 150rem) 150rem, 100vw"
              src={scene.src}
              width={scene.width}
            />}
          </div>
        ))}
      </div>
    </div>
  );
}
