import Phaser from 'phaser';
import './style.css';
import { CombatScene } from './scenes/CombatScene';
import colonie from './data/colonie-01.json';
import { TILE } from './config';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#121016',
  width: colonie.largeur * TILE,
  height: colonie.hauteur * TILE,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [CombatScene],
});

// Exposé pour le débogage et les tests automatisés dans le navigateur.
(window as unknown as { game: Phaser.Game }).game = game;
