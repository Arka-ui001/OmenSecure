const { withDangerousMod } = require("expo/config-plugins");
const fs = require("fs");
const path = require("path");

const RULES = `
# Preserve Room / WorkManager generated implementations looked up by reflection
-keep class * extends androidx.room.RoomDatabase { *; }
-keep class androidx.work.impl.WorkDatabase_Impl { *; }
-keep class androidx.work.** { *; }
`;

module.exports = function withWorkManagerProguard(config) {
  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const proguardPath = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "proguard-rules.pro",
      );
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, "utf8");
        if (!current.includes("WorkDatabase_Impl")) {
          fs.writeFileSync(proguardPath, `${current.trimEnd()}\n${RULES}`);
        }
      }
      return cfg;
    },
  ]);
};
