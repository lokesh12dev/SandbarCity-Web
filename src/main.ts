import * as THREE from 'three';
import { Game } from './game/Game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const status = document.getElementById('loading-status') as HTMLParagraphElement;
const progress = document.getElementById('loading-progress') as HTMLDivElement;
const loadingScreen = document.getElementById('loading-screen') as HTMLDivElement;

const game = new Game();

function onProgress(msg: string, pct: number) {
  status.textContent = msg;
  progress.style.width = pct + '%';
}

game
  .init(canvas, onProgress)
  .then(() => {
    loadingScreen.hidden = true;
    game.start();
    (window as any).__sandbar = { game, THREE, loadedAtMs: Math.round(performance.now()) };
  })
  .catch((err) => {
    console.error(err);
    status.textContent = 'Failed to start SandbarCity: ' + String(err);
  });
