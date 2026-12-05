// trim 後が 13 桁(標準タイプ)か 8 桁(短縮タイプ)の数字でチェックディジットが合えばその文字列、それ以外は null。
export function parseJan(input: string): string | null {
  const jan = input.trim();
  if (!/^(?:[0-9]{13}|[0-9]{8})$/.test(jan)) {
    return null;
  }
  // チェックディジットの直前の桁から左へ、重みを 3・1 と交互にかけて足す
  let sum = 0;
  for (let i = 0; i < jan.length - 1; i++) {
    sum += Number(jan[i]) * ((jan.length - 2 - i) % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10 === Number(jan[jan.length - 1]) ? jan : null;
}
