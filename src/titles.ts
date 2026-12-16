export function isEaFcTitle(name: string): boolean {
  const title = name.replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();
  return /\bEA\s*(?:SPORTS\s*)?FC(?=\b|\d)/i.test(title) ||
    /^FC\s*\d{2,4}\b/i.test(title);
}

function hasCareerSlot(save: Switch.SaveData): boolean {
  let root: URL | undefined;
  try {
    root = save.mount();
    for (const entry of Switch.readDirSync(root) ?? []) {
      if (!/^[a-f0-9]{8}$/i.test(entry)) continue;
      const dir = new URL(entry + "/", root);
      const name = new URL("name", dir);
      if (Switch.statSync(name)?.size !== 19) continue;
      const bytes = Switch.readFileSync(name);
      if (bytes && /^CmPlr\d{14}$/.test(new TextDecoder().decode(bytes)) &&
          Switch.statSync(new URL("INDEX", dir))?.size === 240 &&
          Switch.statSync(new URL("DATA", dir))?.size) return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (root) save.unmount();
  }
}

export function profileSaves(profile: Switch.Profile) {
  const results: {save: Switch.SaveData; title: string}[] = [];
  for (const save of Switch.SaveData) {
    if (save.type !== 1 || !save.uid.every((v,i) => v === profile.uid[i])) continue;
    let title = "";
    try {
      title = new Switch.Application(save.applicationId).name.trim();
    } catch {
      // Some installed titles have unreadable control data. Check the slot format below.
    }
    if (title) {
      if (!isEaFcTitle(title)) continue;
    } else {
      if (!hasCareerSlot(save)) continue;
      title = "Player Career · " + save.applicationId.toString(16).toUpperCase().padStart(16,"0");
    }
    results.push({save,title});
  }
  return results;
}
