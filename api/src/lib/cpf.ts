/**
 * CPF: só a conta dos dígitos verificadores. Quem confirma que a pessoa existe
 * é o Asaas; aqui só evitamos mandar a ele um número digitado errado.
 */
export function cleanCpf(value: string): string | null {
  const digits = value.replace(/\D/g, '')
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return null
  const check = (length: number) => {
    let sum = 0
    for (let i = 0; i < length; i++) sum += Number(digits[i]) * (length + 1 - i)
    const rest = (sum * 10) % 11
    return rest === 10 ? 0 : rest
  }
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]) ? digits : null
}
