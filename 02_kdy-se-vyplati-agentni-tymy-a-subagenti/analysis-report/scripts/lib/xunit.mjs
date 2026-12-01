// Reading xUnit XML results (the format OrchardCore.Tests.exe -xml writes).
function tests(xml) {
  return [...xml.matchAll(/<test\s([^>]*)>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
}

export const failedTests = (xml) => tests(xml).filter((t) => t.result === 'Fail').map((t) => t.name);
export const testCount = (xml) => tests(xml).length;
