// Usuário atual, compartilhado entre módulos sem criar dependência circular (store <-> api).
let uid: string | null = null
export const getUid = () => uid
export const setUid = (v: string | null) => { uid = v }
