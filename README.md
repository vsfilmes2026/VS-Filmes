# VS Filmes — API de catálogo compartilhado (v1)

Esta é a primeira API de servidor para permitir que o catálogo seja compartilhado entre instalações do VS Filmes.

## O que oferece
- `GET /api/health`: saúde do serviço.
- `POST /api/auth/login`: login do administrador e token JWT.
- `GET /api/titles`: catálogo publicado, sem autenticação.
- `GET /api/admin/titles`: listar todos os títulos (admin).
- `POST /api/admin/titles`: cadastrar título (admin).
- `PUT /api/admin/titles/:id`: editar título (admin).
- `PATCH /api/admin/titles/:id/publish`: publicar/ocultar (admin).
- `DELETE /api/admin/titles/:id`: excluir (admin).

## Configuração
Requer Node.js 20+ e HTTPS em produção.

1. Copie `.env.example` para `.env`.
2. Defina `JWT_SECRET` aleatório com pelo menos 32 caracteres.
3. Defina `ADMIN_EMAIL` e `ADMIN_PASSWORD` fortes e exclusivos.
4. Configure `CORS_ORIGIN` com o domínio do frontend, se aplicável.
5. Execute `npm install` e `npm start`.

O banco SQLite é criado automaticamente em `data/vs-filmes.sqlite`.

## Importante antes de produção
- Hospedar atrás de HTTPS.
- Configurar backup automático do banco e monitoramento.
- Não usar senha real compartilhada em chats.
- Criar política de privacidade e termos, adequados à LGPD.
- Não cadastrar links sem autorização de distribuição.
- Este pacote é API inicial; o APK atual ainda não está conectado a ela. A próxima etapa de integração é configurar a URL da API no app e trocar o cadastro local por chamadas autenticadas.
- Não há streaming de vídeo embutido: `playback_url` apenas guarda o endereço HTTPS fornecido pelo administrador.
