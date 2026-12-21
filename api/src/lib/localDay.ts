/** `AAAA-MM-DD` no fuso de São Paulo, que é o do Asaas e o de quem paga. */
export const localDay = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
