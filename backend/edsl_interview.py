"""Run one real EDSL interview. The parent owns the Groq key, quota and dispatch ledger."""
import json
import sys
from contextlib import redirect_stdout


def interview(task, complete):
    from edsl import Agent, Cache, QuestionFreeText, Scenario, Survey
    from edsl.inference_services.services.groq_service import GroqService

    agent = Agent(traits=task["traits"])
    scenario = Scenario({"subject": task["subject"], "body": task["body"]})
    question = QuestionFreeText(question_name="reaction", question_text=(
        "You received this unsolicited email at work. Use your own priorities and communication habits. "
        "The email is the message you received. Decide what you would actually do. "
        "If you would leave it unanswered, return exactly NO_REPLY. If you would reply, write POSITIVE "
        "or NEGATIVE alone on the first line and your actual email on the following lines. Use POSITIVE "
        "when you are open to continuing the conversation, including asking a substantive question. "
        "Use NEGATIVE when you decline or close the conversation, even politely. Write the email in "
        "your own voice. Leave the label and any explanation out of the email itself.\n\n"
        "Subject: {{ scenario.subject }}\n\n{{ scenario.body }}"
    ))
    # Keep EDSL's Groq response parser. Route the transport through the parent so all
    # workers share token accounting and only a committed interview slot can spend a call.
    model_class = GroqService.create_model(task["model"])
    used = False

    async def one_call(self, user_prompt, system_prompt="", **kwargs):
        nonlocal used
        if used:
            raise RuntimeError("The interview has already used its only call.")
        used = True
        return complete([{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}])

    model_class.async_execute_model_call = one_call
    model = model_class(rpm=60, tpm=8000)
    result = Survey([question]).by(agent).by(scenario).by(model).run(
        n=1, cache=Cache(), offload_execution=False, disable_remote_inference=True, disable_remote_cache=True, use_api_proxy=False,
        skip_retry=True, stop_on_exception=True, check_api_keys=False, progress_bar=False,
    )
    answer = result[0]["answer"]["reaction"]
    if not used or not isinstance(answer, str) or not answer.strip():
        raise ValueError("EDSL returned an incomplete interview.")
    return answer.strip()


def main():
    channel = sys.stdout

    def send(message):
        channel.write(json.dumps(message) + "\n")
        channel.flush()

    def complete(messages):
        send({"messages": messages})
        return json.loads(sys.stdin.readline())

    task = json.loads(sys.stdin.readline())
    with redirect_stdout(sys.stderr):
        answer = interview(task, complete)
    send({"answer": answer})


if __name__ == "__main__":
    main()
