#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Skills Hub 进程管理脚本
# 用法: ./run.sh {start|stop|status|log|restart}
# ──────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PIDS_DIR="$SCRIPT_DIR/pids"
LOGS_DIR="$SCRIPT_DIR/logs"
DATA_DIR="$SCRIPT_DIR/backend/data"
BACKEND_DIR="$SCRIPT_DIR/backend"
FRONTEND_DIR="$SCRIPT_DIR/frontend"

BACKEND_PORT=10030
FRONTEND_PORT=10031
PYTHON="$BACKEND_DIR/.venv/bin/python"

# ── 颜色 ──
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

ensure_dirs() {
    mkdir -p "$PIDS_DIR" "$LOGS_DIR" "$DATA_DIR"
}

is_running() {
    local pidfile="$1"
    if [ -f "$pidfile" ]; then
        local pid
        pid=$(cat "$pidfile")
        if kill -0 "$pid" 2>/dev/null; then
            return 0
        fi
    fi
    return 1
}

# ── start ──
do_start() {
    ensure_dirs

    # 检查是否已运行
    if is_running "$PIDS_DIR/backend.pid"; then
        echo -e "${YELLOW}后端已在运行 (PID: $(cat "$PIDS_DIR/backend.pid"))${NC}"
    fi
    if is_running "$PIDS_DIR/frontend.pid"; then
        echo -e "${YELLOW}前端已在运行 (PID: $(cat "$PIDS_DIR/frontend.pid"))${NC}"
    fi

    # ── 1. 加载 .env（如果有）──
    if [ -f "$BACKEND_DIR/.env" ]; then
        echo -e "${CYAN}[1/5] 加载 .env 配置...${NC}"
    else
        echo -e "${CYAN}[1/5] 未找到 backend/.env，使用默认配置${NC}"
    fi

    # ── 2. 数据库迁移 ──
    echo -e "${CYAN}[2/5] 执行数据库迁移...${NC}"
    cd "$BACKEND_DIR"
    "$PYTHON" -m alembic upgrade head 2>&1 | tail -3
    cd "$SCRIPT_DIR"

    # ── 3. 启动后端 ──
    if ! is_running "$PIDS_DIR/backend.pid"; then
        echo -e "${CYAN}[3/5] 启动后端 API (port $BACKEND_PORT)...${NC}"
        cd "$BACKEND_DIR"
        nohup "$PYTHON" -m uvicorn app.main:app \
            --host 0.0.0.0 \
            --port "$BACKEND_PORT" \
            --workers 1 \
            >> "$LOGS_DIR/backend.log" 2>&1 &
        echo $! > "$PIDS_DIR/backend.pid"
        cd "$SCRIPT_DIR"
        sleep 1
        if is_running "$PIDS_DIR/backend.pid"; then
            echo -e "  ${GREEN}✓ 后端已启动 (PID: $(cat "$PIDS_DIR/backend.pid"))${NC}"
        else
            echo -e "  ${RED}✗ 后端启动失败，请检查 $LOGS_DIR/backend.log${NC}"
            return 1
        fi
    fi

    # ── 4. 构建前端（如果需要）──
    if [ ! -d "$FRONTEND_DIR/.next" ]; then
        echo -e "${CYAN}[4/5] 首次运行，构建前端...${NC}"
        cd "$FRONTEND_DIR"
        npm run build >> "$LOGS_DIR/frontend-build.log" 2>&1
        cd "$SCRIPT_DIR"
        echo -e "  ${GREEN}✓ 前端构建完成${NC}"
    else
        echo -e "${CYAN}[4/5] 前端已构建，跳过 (如需重新构建: cd frontend && npm run build)${NC}"
    fi

    # ── 5. 启动前端 ──
    if ! is_running "$PIDS_DIR/frontend.pid"; then
        echo -e "${CYAN}[5/5] 启动前端 Web (port $FRONTEND_PORT)...${NC}"
        cd "$FRONTEND_DIR"
        nohup npx next start -p "$FRONTEND_PORT" \
            >> "$LOGS_DIR/frontend.log" 2>&1 &
        echo $! > "$PIDS_DIR/frontend.pid"
        cd "$SCRIPT_DIR"
        sleep 2
        if is_running "$PIDS_DIR/frontend.pid"; then
            echo -e "  ${GREEN}✓ 前端已启动 (PID: $(cat "$PIDS_DIR/frontend.pid"))${NC}"
        else
            echo -e "  ${RED}✗ 前端启动失败，请检查 $LOGS_DIR/frontend.log${NC}"
            return 1
        fi
    fi

    echo ""
    echo -e "${GREEN}╔══════════════════════════════════════════════╗${NC}"
    echo -e "${GREEN}║           Skills Hub 已启动                  ║${NC}"
    echo -e "${GREEN}╠══════════════════════════════════════════════╣${NC}"
    echo -e "${GREEN}║${NC}  后端 API:  ${CYAN}http://0.0.0.0:$BACKEND_PORT${NC}          ${GREEN}║${NC}"
    echo -e "${GREEN}║${NC}  前端 Web:  ${CYAN}http://0.0.0.0:$FRONTEND_PORT${NC}          ${GREEN}║${NC}"
    echo -e "${GREEN}║${NC}  数据库:    ${CYAN}backend/data/skills_hub.db${NC}     ${GREEN}║${NC}"
    echo -e "${GREEN}║${NC}  日志:      ${CYAN}logs/backend.log${NC}               ${GREEN}║${NC}"
    echo -e "${GREEN}║${NC}             ${CYAN}logs/frontend.log${NC}              ${GREEN}║${NC}"
    echo -e "${GREEN}╠══════════════════════════════════════════════╣${NC}"
    echo -e "${GREEN}║${NC}  ./run.sh status   查看状态               ${GREEN}║${NC}"
    echo -e "${GREEN}║${NC}  ./run.sh log      查看日志               ${GREEN}║${NC}"
    echo -e "${GREEN}║${NC}  ./run.sh stop     停止服务               ${GREEN}║${NC}"
    echo -e "${GREEN}╚══════════════════════════════════════════════╝${NC}"
}

# ── stop ──
do_stop() {
    local stopped=0

    if is_running "$PIDS_DIR/frontend.pid"; then
        local pid
        pid=$(cat "$PIDS_DIR/frontend.pid")
        echo -e "${CYAN}停止前端 (PID: $pid)...${NC}"
        # Kill process group to ensure child processes (node) are also killed
        kill -- -"$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
        rm -f "$PIDS_DIR/frontend.pid"
        stopped=1
    fi
    # Also kill any process still holding the frontend port
    fuser -k "$FRONTEND_PORT"/tcp 2>/dev/null || true

    if is_running "$PIDS_DIR/backend.pid"; then
        local pid
        pid=$(cat "$PIDS_DIR/backend.pid")
        echo -e "${CYAN}停止后端 (PID: $pid)...${NC}"
        kill "$pid" 2>/dev/null || true
        rm -f "$PIDS_DIR/backend.pid"
        stopped=1
    fi

    # 清理残留 PID 文件
    rm -f "$PIDS_DIR/backend.pid" "$PIDS_DIR/frontend.pid" 2>/dev/null || true

    if [ $stopped -eq 1 ]; then
        echo -e "${GREEN}✓ Skills Hub 已停止${NC}"
    else
        echo -e "${YELLOW}没有运行中的服务${NC}"
    fi
}

# ── status ──
do_status() {
    echo -e "${CYAN}Skills Hub 服务状态${NC}"
    echo "────────────────────────────────"

    if is_running "$PIDS_DIR/backend.pid"; then
        local pid
        pid=$(cat "$PIDS_DIR/backend.pid")
        echo -e "  后端 API:  ${GREEN}运行中${NC} (PID: $pid, port: $BACKEND_PORT)"
    else
        echo -e "  后端 API:  ${RED}未运行${NC}"
    fi

    if is_running "$PIDS_DIR/frontend.pid"; then
        local pid
        pid=$(cat "$PIDS_DIR/frontend.pid")
        echo -e "  前端 Web:  ${GREEN}运行中${NC} (PID: $pid, port: $FRONTEND_PORT)"
    else
        echo -e "  前端 Web:  ${RED}未运行${NC}"
    fi

    if [ -f "$DATA_DIR/skills_hub.db" ]; then
        local size
        size=$(du -h "$DATA_DIR/skills_hub.db" | cut -f1)
        echo -e "  数据库:    ${GREEN}$size${NC} ($DATA_DIR/skills_hub.db)"
    else
        echo -e "  数据库:    ${YELLOW}未创建${NC}"
    fi

    echo "────────────────────────────────"
}

# ── log ──
do_log() {
    local target="${1:-all}"
    case "$target" in
        backend)
            [ -f "$LOGS_DIR/backend.log" ] && tail -f "$LOGS_DIR/backend.log" || echo "日志文件不存在"
            ;;
        frontend)
            [ -f "$LOGS_DIR/frontend.log" ] && tail -f "$LOGS_DIR/frontend.log" || echo "日志文件不存在"
            ;;
        all|*)
            tail -f "$LOGS_DIR/backend.log" "$LOGS_DIR/frontend.log" 2>/dev/null || echo "日志文件不存在"
            ;;
    esac
}

# ── restart ──
do_restart() {
    do_stop
    sleep 1
    do_start
}

# ── main ──
case "${1:-help}" in
    start)   do_start ;;
    stop)    do_stop ;;
    status)  do_status ;;
    log)     do_log "${2:-all}" ;;
    restart) do_restart ;;
    *)
        echo "Skills Hub 进程管理"
        echo ""
        echo "用法: $0 {start|stop|status|log|restart}"
        echo ""
        echo "  start    启动后端和前端服务"
        echo "  stop     停止所有服务"
        echo "  status   查看服务状态"
        echo "  log      查看日志 (可选: backend|frontend)"
        echo "  restart  重启所有服务"
        ;;
esac
