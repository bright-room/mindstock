// trim 後が 13 桁の数字で EAN-13 のチェックディジットが合えばその文字列、それ以外は null。
export function parseJan(input: string): string | null {
  const jan = input.trim();
  if (!/^[0-9]{13}$/.test(jan)) {
    return null;
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(jan[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10 === Number(jan[12]) ? jan : null;
}
