const { chromium } = require("playwright-core");
(async () => {
  try {
    const p = chromium.executablePath();
    console.log("execPath:", p);
  } catch (e) {
    console.log("pathErr:", e.message.split("\n")[0]);
  }
  try {
    const b = await chromium.launch();
    console.log("LAUNCH OK");
    await b.close();
  } catch (e) {
    console.log("LAUNCH FAIL:", e.message.split("\n").slice(0, 3).join(" | "));
  }
})();
