# EA SPORTS FC Save Editor

> **New in v0.0.3 — Player Position**
>
> Choose from **16 positions** in your existing Player Career, from goalkeeper (GK) to striker (ST). Open **Edit Save → Player Position**, select a position with **A**, then open **Review Changes** and press **Y** to save.

The editor detects installed editions of EA SPORTS FC on Nintendo Switch by game title, without relying on a fixed list of release years. If the selected profile has saves for more than one edition, choose the game you want from the list.

**Only EA SPORTS FC 27 has been tested.** We used real saves exported from a Switch to test reading, editing, and reverting changes in memory. Compatibility with other editions, including future releases, depends on those games using the same save format and field layout as FC 27. On-console testing is still pending.

## Download and install

You'll need a Nintendo Switch running Atmosphère with access to the Homebrew Menu.

1. Open the [GitHub Releases page](https://github.com/andr30z/nx-eafc-save-editor/releases) and select the version you want. Under **Assets**, download the file ending in `.nro`. The **Source code** archives are for building the editor yourself.
2. On your Switch's microSD card, open the `switch` folder and create a folder named `nx-eafc-saveeditor` if needed. Copy the downloaded `.nro` into it. To update an existing installation, replace the old editor `.nro` and keep the `backups` folder.
3. Close EA SPORTS FC. With Atmosphère's default settings, hold **R** while launching a game from the HOME Menu. Keep holding **R** through profile selection until the Homebrew Menu opens in application mode.
4. In the Homebrew Menu, open the `nx-eafc-saveeditor` folder if needed, select **NX EAFC Save Editor**, and press **A** to launch it.

## Using the editor

Choose a profile and open a save by title. On the **Edit Save** screen, press **A** to edit a field. For attributes and Skill Moves, tap or hold left or right on the D-pad or either analog stick. Press **X** to reset the rating, **A** to confirm, or **B** to cancel. Text fields use the Switch keyboard. Select **Review Changes** to compare the original and new values. Press **Y** to save or **B** to go back. The hex editor is available under **Advanced**.

## Supported fields

The editor identifies the career save format from the sections in the save slot and the records inside the Zstandard-compressed block. Use **L** and **R** to page through the fields. Press **A** to edit a field, enter the new value, then select **Review Changes** at the top of the list.

- **Player Position** — available when the career record and player table agree on the current position. The editor updates both records together. Position changes passed save and reload tests on four FC 27 careers and still need in-game confirmation.
  - **Goalkeeper** — GK
  - **Defenders** — RWB, RB, CB, LB, LWB
  - **Midfielders** — CDM, LDM, RM, CM, LM, CAM
  - **Forwards** — CF, RW, ST, LW
- **Player details** — available funds, date of birth, short name, first name, and last name. The first and last names must each retain their original byte length because they also appear in variable-length records. The editor updates all identified copies of the full name together.
- **29 individual attributes** — each field controls one rating from 1 to 99. Nine attributes were identified by their unique ratings. The other 20 are marked as provisional because several attributes shared the same ratings in both saves, so their positions had to be inferred.
- **Skill moves** — select 1 to 5 stars. Changing the Player Career value from 4 to 5 was verified in EA SPORTS FC 27 on Switch.
- **Weak Foot** — choose 1 to 5 stars. The editor updates matching ratings in the career record and player table. This was confirmed in EA SPORTS FC 27 on Switch.
- **Season (experimental counter)** — an integer from 0 to 15 found in the player record. Both sample saves contained the value 10. Its effect on retirement has yet to be verified in the game.

When saving career changes, the editor recompresses the block, decompresses it to verify the result, and preserves the space allocated to the slot. Run `npm test` to test both sample saves in memory. Whether the game accepts edited saves still needs to be verified on the console.

Guided mode copies all three slot files to `sdmc:/switch/nx-eafc-saveeditor/backups/<save-id>/<timestamp>/<slot-folder>/` and verifies the backup before writing changes. To restore a backup, replace the corresponding slot folder in a save export from the same profile with the backed-up folder, then restore the export using your save manager. Advanced mode backs up only the file you edit.

## Building

With Node.js 22.20 or later, run `npm ci` followed by `npm run build`. The build runs TypeScript in strict mode before packaging. To check types separately, run `npm run typecheck`. The build writes the standalone NRO to the project root.

