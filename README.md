<div align="center">

<img src="docs/img/banniere.svg" alt="ModBench">

**Le launcher Minecraft simple : versions, mods, maps et parties entre amis.**

<a href="../../releases/latest"><img src="docs/img/btn-telecharger.svg" alt="Télécharger"></a>

<a href="#installer"><img src="docs/img/btn-installer.svg" alt="Installer"></a>
<a href="#mods-et-maps"><img src="docs/img/btn-mods.svg" alt="Mods et maps"></a>
<a href="#multijoueur"><img src="docs/img/btn-multi.svg" alt="Multijoueur"></a>
<a href="#partager"><img src="docs/img/btn-partage.svg" alt="Partager"></a>
<a href="#aide"><img src="docs/img/btn-aide.svg" alt="Aide"></a>

</div>

| | |
|:-:|---|
| <img src="docs/img/ic-jeu.svg" width="32" alt=""> | Toutes les versions, avec Fabric, Forge, NeoForge ou Quilt |
| <img src="docs/img/ic-mods.svg" width="32" alt=""> | Mods, shaders, data packs et packs de ressources depuis Modrinth et CurseForge |
| <img src="docs/img/ic-maps.svg" width="32" alt=""> | Maps ajoutées en déposant leur `.zip` |
| <img src="docs/img/ic-multi.svg" width="32" alt=""> | Parties à distance ou sur le réseau local, sans serveur |
| <img src="docs/img/ic-partage.svg" width="32" alt=""> | Modpacks partagés par un lien ou un petit fichier |
| <img src="docs/img/ic-java.svg" width="32" alt=""> | Java et MultiMC installés automatiquement |

## Installer

1. Télécharge `ModBench-Installer.exe` et ouvre-le (Windows 64 bits).
2. Clique sur « Se connecter » et ajoute ton compte Microsoft. Il doit posséder Minecraft.
3. Choisis une version, puis clique sur **JOUER**.

## Mods et maps

L'onglet **Contenu** range tout par type. Installe depuis **Parcourir**, ou dépose un fichier dans la fenêtre. Les fichiers compatibles qui arrivent dans Téléchargements sont rangés tout seuls.

## Multijoueur

1. Dans **Multijoueur**, clique sur « Activer » (cela installe [e4mc](https://modrinth.com/mod/e4mc)).
2. En jeu : Échap, puis « Ouvrir au LAN ».
3. Reviens dans l'app et copie l'invitation pour tes amis.

## Partager

Clique sur **Partager**, puis copie le lien ou enregistre un fichier `.modbench`. Ton ami l'ouvre et obtient la même version avec les mêmes mods.

## Aide

<details><summary><b>Windows affiche un avertissement</b></summary>

L'installateur n'est pas signé. Clique sur « Informations complémentaires », puis « Exécuter quand même ».
</details>

<details><summary><b>Voir les mods CurseForge dans l'app</b></summary>

Crée une clé gratuite sur [console.curseforge.com](https://console.curseforge.com/) et colle-la dans Réglages.
</details>

<details><summary><b>Un mod reste dans « Fichiers détectés »</b></summary>

Il ne correspond pas à la version ou au chargeur choisi. La raison est indiquée à côté du fichier.
</details>

<details><summary><b>Compiler le projet</b></summary>

```
npm install
npm start
npm test
npm run dist
```
</details>

---

Projet non officiel, sans lien avec Mojang, Microsoft, CurseForge, Modrinth ou MultiMC.
