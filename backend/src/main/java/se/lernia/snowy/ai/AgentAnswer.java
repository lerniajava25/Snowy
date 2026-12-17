package se.lernia.snowy.ai;

import java.util.List;

record AgentAnswer(String answer, List<Long> reportIds) {
    AgentAnswer(String answer) {
        this(answer, List.of());
    }
}
