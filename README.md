# Échiquier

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

## Déploiement

Déployez le frontend Vite et le serveur Node sur des services accessibles depuis Internet. L’application doit être servie via HTTPS et le serveur Socket.IO doit accepter les WebSocket. Configurez `PORT` sur le port fourni par l’hébergeur et `CLIENT_ORIGIN` avec l’origine exacte du frontend (par exemple `https://jeu.example.com`). Le proxy Vite `/socket.io` n’est utilisé qu’en développement ; en production, le client se connecte à la même origine que le frontend par défaut. Pour héberger frontend et serveur sur des origines distinctes, définissez `VITE_SERVER_URL` au moment du build du frontend et `CLIENT_ORIGIN` côté serveur.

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

Le moteur est isolé derrière `server/game-engine.ts`, ce qui permet d’ajouter d’autres règles sans mêler leur validation au transport multijoueur.
