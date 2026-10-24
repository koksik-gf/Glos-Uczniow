FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
RUN npm run check
ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/data/glos.sqlite
EXPOSE 3000
CMD ["npm","start"]
