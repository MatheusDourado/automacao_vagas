# Padrões de engenharia

Fonte: contrato v2.2 aplicado por autorização do usuário em 03/12/2026. Escopo: este repositório. Confiança: `verified` quanto à política adotada.

Aplicar KISS e YAGNI. Separar responsabilidades quando houver necessidade demonstrada; não antecipar camadas, integrações ou frameworks. Preservar convenções quando a stack existir.

Mudanças de comportamento exigem aceite e verificação proporcionais; correções devem reproduzir o defeito e provar a regressão quando viável. Não desativar gates para obter aprovação. Registrar falhas preexistentes separadamente.

Validação de entradas, autorização no servidor, menor privilégio, tratamento de erros, logs sem segredos e acessibilidade devem ser considerados conforme o produto real. Não é permitido deduzir requisitos de autenticação, múltiplos clientes ou dados de RH apenas pelo nome do projeto.

Revisão deve avaliar corretude, risco, contratos e escopo. Revisão independente é necessária para mudanças de alto risco quando autorizadas; não substituir evidência por aprovação de agente.

O núcleo offline possui pnpm lint, pnpm typecheck, pnpm test e pnpm verify; os testes Python existentes validam a infraestrutura. Ainda não existe build de aplicação. A direção de stack do RFC e o primeiro incremento estão em docs/product.md. Ao implementar, registrar runtime, gerenciador e lockfile reais e validar seus scripts antes de documentá-los. Reconciliar o conhecimento após cada entrega conforme KNOW-01.
