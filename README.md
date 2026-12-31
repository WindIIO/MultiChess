# MultiChess

Jeu d’échecs privé en temps réel, sans compte utilisateur. Le navigateur gère l’affichage et les interactions ; le serveur garde l’état autoritaire de chaque partie et valide chaque coup avec `chess.js` (fork BSD-2-Clause compatible Chess960).

## Lancer en local

Prérequis : Node.js 20 ou plus récent.

```sh
npm install
npm run dev
```

Ouvrir http://localhost:5173. Le serveur Socket.IO démarre sur le port 3001. Pour essayer à deux sur le même réseau, ouvrez l’adresse réseau de la machine hôte sur le port 5173 depuis le second appareil.

```sh
npm test
npm run build
```

## Déploiement sur Render

Le dépôt contient `render.yaml` pour déployer le frontend et le serveur Socket.IO ensemble sur le même service :

1. Connectez-vous à Render et choisissez **New → Blueprint**.
2. Reliez votre compte GitHub si demandé, puis sélectionnez `WindIIO/MultiChess`.
3. Vérifiez le service `multichess` et choisissez **Apply**.
4. Une fois le déploiement terminé, Render affiche l’URL publique du site. Les prochains commits sur `main` seront déployés automatiquement.

Le service Node sert les fichiers Vite et gère les WebSocket à la même origine. Le plan gratuit peut mettre le service en veille après une période inactive ; le premier accès suivant peut prendre un moment. Les parties sont gardées en mémoire et disparaissent si le service redémarre.

## Architecture

- `src/` : interface React responsive et échiquier interactif.
- `server/game-engine.ts` : contrat indépendant du moteur de règles.
- `server/classic-chess-engine.ts` : adaptation du moteur classique `chess.js`.
- `server/game-service.ts` : gestion des salons, sièges et orchestration des coups.
- `server/index.ts` : API temps réel Socket.IO et serveur Express.

Chaque salon accepte deux jetons de siège aléatoires ; seul leur détenteur peut jouer pour ce siège. Les règles légales (échec, mat, pat, roque, prise en passant, promotion et nulles) sont validées exclusivement côté serveur. Les parties sont conservées en mémoire : elles persistent aux actualisations/reconnexions, mais sont perdues au redémarrage du serveur. Aucun état de partie n’est stocké dans le navigateur.

## Modes disponibles

- **Classique** : mise en place et règles orthodoxes.
- **Placement aléatoire (Chess960)** : nouvelle position valide à chaque salon ; les pions restent en place, les fous commencent sur des couleurs opposées, le roi est entre les tours et le roque Chess960 est pris en charge.
- **Composition personnalisée** : chaque joueur réordonne ses pièces majeures (matériel classique complet) avant la partie. Les pions restent sur leur rangée ; la position est validée côté serveur et respecte les contraintes Chess960. La partie démarre lorsque les deux joueurs confirment.
- **Chaos Bonus** : chaque joueur reçoit secrètement une carte par rareté, peut relancer son tirage une fois gratuitement, puis paie 1 point du budget pour toute relance supplémentaire. Il peut enregistrer provisoirement une carte (conservée après actualisation), puis verrouille deux cartes ; les capacités et leurs effets sont contrôlés par le serveur et les choix ne sont révélés qu’après validation des deux joueurs.
- **Chaos Risque** : même draft privé avec des capacités accompagnées de contreparties. Les deux modes Chaos gardent les déplacements et la sécurité du roi validés côté serveur.

Le catalogue des cartes est défini dans `shared/card-catalog.ts`. Le moteur reste isolé derrière `server/game-engine.ts`, ce qui permet d’ajouter d’autres règles sans mêler leur validation au transport multijoueur.
