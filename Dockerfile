# Dockerfile (اختياري للنشر عبر Docker)
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --only=production
COPY . .
ENV TZ=Asia/Amman
EXPOSE 3000
CMD ["node", "server.js"]
