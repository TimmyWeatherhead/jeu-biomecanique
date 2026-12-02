# Colosses (nom provisoire)

Jeu de stratégie bio-mécanique sur navigateur : on pilote en direct une meute de guerriers animaux en armure, armés d'armes bio-mécaniques, pour assaillir des colonies vivantes.

Ce dépôt contient le **prototype de combat (phase 1)** : un Épineur contre une colonie fixe.

## Lancer le jeu

Il faut [Node.js](https://nodejs.org/) 20 ou plus récent.

```bash
npm install
npm run dev      # ouvre le jeu sur http://localhost:5173
npm test         # tests de la logique (ligne de vue, chemins, score)
npm run build    # version optimisée dans dist/
```

## Commandes

| Action | Souris | Clavier |
|---|---|---|
| Déployer | Clic dans la zone verte, à gauche | |
| Sélectionner | Clic sur une créature ou sa carte | 1, 2, 3 ; A pour toutes |
| Se déplacer | Clic sur le sol | |
| Attaquer en priorité | Clic sur une structure | |
| Salve d'épines | Bouton, puis glisser sur jusqu'à 5 cibles | Q |
| Annuler la visée | Clic droit | Échap |
| Pause | Bouton ❚❚ | Échap |

## Organisation

- `src/scenes/CombatScene.ts` : la scène de combat (Phaser).
- `src/hud.ts`, `src/style.css`, `index.html` : l'interface en HTML par-dessus le jeu.
- `src/logic/` : la logique pure et testée (ligne de vue, recherche de chemin, score).
- `src/data/` : les valeurs de jeu en JSON (créatures, structures, colonie). On équilibre ici sans toucher au code.
- `public/sprites/` : les sprites vectoriels.
- `tests/` : tests unitaires (Vitest).

Les règles suivent le document « Cas d'utilisation : noyau de combat (phase 1) ».
