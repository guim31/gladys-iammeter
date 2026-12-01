# IAMMETER

Lisez vos compteurs d'énergie Wi-Fi [IAMMETER](https://www.iammeter.com) dans
Gladys, en réseau local : le monophasé **WEM3080** (et l'ancien **WEM3162**)
et les triphasés **WEM3080T**, **WEM3046T** et **WEM3050T**. Puissance, index
d'import et d'export, tension et courant (par phase sur les triphasés), prêts
pour l'onglet énergie de Gladys, avec un widget de tableau de bord, quatre
déclencheurs de scène et une action de scène. Ni compte ni cloud : Gladys lit
chaque compteur directement, par son API locale.

> **Développée sans le matériel : vos retours sont les bienvenus.** Cette
> intégration a été construite et testée avec le simulateur officiel
> d'IAMMETER, les réponses documentées des compteurs et un compteur simulé,
> pas avec un vrai compteur. Si quelque chose ne marche pas comme décrit,
> dites-le sur le [forum Gladys](https://community.gladysassistant.com) ou
> dans les [issues](https://github.com/guim31/gladys-iammeter/issues).

## Ce qu'il faut

- Gladys Assistant 5.1.0 ou plus récent.
- Un compteur IAMMETER connecté à votre Wi-Fi, sur le même réseau que Gladys,
  avec une adresse IP fixe (bail DHCP réservé sur votre box).
- L'identifiant et le mot de passe de la page web du compteur : `admin` /
  `admin` par défaut.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis **Installer depuis GitHub**, et
   saisissez `https://github.com/guim31/gladys-iammeter`.
2. Dans l'onglet **Configuration** :
   - **Adresses IP des compteurs** : une ou plusieurs adresses, séparées par
     des virgules (`192.168.1.50, 192.168.1.51`). Ajoutez `:port` si votre
     compteur ne répond pas sur le port 80.
   - **Identifiant** et **Mot de passe** : ceux de la page web du compteur.
     Laissez le mot de passe vide si vous ne l'avez jamais changé (`admin`).
   - **Intervalle d'actualisation** : 5 s, 10 s (par défaut), 30 s ou 1 min.
   - **Langue des noms de fonctionnalités** : les noms sont donnés à l'ajout
     d'un compteur, dans cette langue.
3. Lancez **Tester les compteurs** : chaque adresse dit si elle a été lue,
   avec la puissance mesurée, ou pourquoi elle ne l'a pas été (pas de
   réponse, identifiant ou mot de passe refusé, pas un compteur IAMMETER).
4. Ouvrez l'onglet **Découverte** et ajoutez vos compteurs.

Monophasés et triphasés sont reconnus seuls. Un compteur est identifié par son
numéro de série : si son adresse IP change, saisissez la nouvelle, l'appareil
et son historique restent les mêmes.

## Les appareils dans Gladys

Un appareil par compteur. Chaque compteur a :

- **Puissance** (W) : signée, positive quand la maison tire sur le réseau,
  négative quand elle y renvoie (surplus solaire). Sur un triphasé, la somme
  des phases (ou le total net quand le compteur le donne).
- **Index import** (kWh) : l'énergie tirée du réseau. C'est l'index que
  l'onglet énergie de Gladys transforme en consommation et en coût.
- **Index export** (kWh) : l'énergie renvoyée au réseau, affichée comme index
  d'export réseau (jamais comptée comme consommation).

Un monophasé ajoute **Tension** (V) et **Courant** (A). Un triphasé ajoute,
pour les phases A, B et C : **Puissance phase** A, B, C, **Tension phase** A,
B, C et **Courant phase** A, B, C.

Les puissances partent vers Gladys à chaque lecture quand elles changent ;
index, tensions et courants au plus une fois par minute ; chaque valeur à
nouveau après 30 min sans changement. Un compteur qui ne répond pas à trois
lectures de suite affiche le badge « injoignable » ; ses valeurs restent.

La fréquence et le facteur de puissance n'ont ni unité ni type dans Gladys :
ils sont dans le widget et dans les sorties de l'action de scène.

## Widget du tableau de bord

**IAMMETER en direct** montre un compteur : sa **Puissance** en jauge (à
droite quand la maison tire sur le réseau, à gauche quand elle y renvoie),
les index **Import** et **Export**, et une liste avec tension, courant,
puissance et facteur de puissance de chaque **Phase**, la **Fréquence** du
réseau et l'état du compteur. Réglages : le compteur (vide : le premier), et
**Masquer le détail des phases**.

## Scènes

### Déclencheurs

- **Le compteur ne répond plus** : un compteur n'a pas répondu à trois
  lectures de suite (coupure de courant, Wi-Fi perdu).
- **Le compteur répond à nouveau** : il est de nouveau lu.
- **Une phase est perdue** : la tension d'une phase d'un compteur triphasé
  passe sous 100 V. Variables : la phase (A, B ou C) et sa tension.
- **Une phase revient** : la tension d'une phase perdue remonte au-dessus de
  180 V.

Chacun peut se limiter à un compteur, et ceux des phases à certaines phases.
Rien ne se déclenche à la première lecture après un démarrage ou une perte de
contact.

### Actions

- **Lire un compteur IAMMETER** : lit le compteur maintenant et donne aux
  actions suivantes sa puissance, ses index d'import et d'export, sa tension
  (moyenne des phases), sa fréquence et son facteur de puissance. Elle échoue
  si le compteur ne répond pas.

### Idées de scènes

- Recevoir un message quand une phase de la maison est perdue, puis quand
  elle revient.
- Lancer le lave-vaisselle quand la puissance est négative (surplus solaire)
  depuis un moment, avec le déclencheur de fonctionnalité de Gladys sur
  **Puissance**.
- Vous envoyer chaque soir la fréquence et le facteur de puissance avec
  **Lire un compteur IAMMETER**.

## Dépannage

- **« Identifiant ou mot de passe refusé »** : saisissez ceux de la page web
  du compteur (ouvrez `http://<IP du compteur>` dans un navigateur pour les
  vérifier).
- **« Pas de réponse »** : vérifiez l'adresse IP, que le compteur est
  alimenté et sur le même réseau que Gladys. L'intégration tourne dans un
  conteneur en réseau pont : le compteur doit être joignable depuis la
  machine de Gladys.
- **« N'est pas un compteur IAMMETER »** : l'adresse répond, mais pas comme un
  compteur (autre appareil, ou port qui n'est pas celui du compteur).
- Lancez **Tester les compteurs** après chaque changement, et lisez les logs
  de l'intégration (`LOG_LEVEL=debug` pour voir chaque lecture).

## Limites

- API locale seulement (`/api/monitor`, ou `/monitorjson` sur les anciens
  firmwares). MQTT, Modbus TCP et le cloud IAMMETER ne sont pas utilisés.
- Le compteur est interrogé au rythme choisi ; la documentation d'IAMMETER ne
  donne pas de limite pour l'API locale, 5 s est l'intervalle le plus court
  proposé.
- L'index d'export est affiché comme un export réseau : un compteur qui
  mesure un onduleur solaire plutôt que l'arrivée réseau n'est pas compté
  comme production.
- La puissance et l'énergie réactives des triphasés ne sont pas lues.
- Sans lien avec IAMMETER.
